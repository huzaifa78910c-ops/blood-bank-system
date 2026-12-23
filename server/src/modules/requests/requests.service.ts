/**
 * FR-07 to FR-09, UC-05 / UC-06: blood requests, approval and issue.
 *
 * Status flow: Pending -> Approved -> Fulfilled, or Pending/Approved -> Rejected.
 *   - A request whose compatible stock is short is flagged (shortage) and
 *     stays Pending (UC-05 3a); blood bank staff and administrators are told.
 *   - Urgent and Critical requests alert the Blood Bank Administrators.
 *   - Issue takes compatible Available, unexpired units with the earliest
 *     expiry first. Units and the request are locked in one transaction, so
 *     a unit can never be issued twice and stock never goes negative.
 *     Issuing fewer units than outstanding is a partial issue; the request
 *     stays Approved until every unit is issued (gap 4).
 *   - Every status change is written to the audit log (which also gives the
 *     request's timeline) and to the requester's notifications.
 */
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { Knex } from 'knex';
import { COMPATIBLE_DONORS, localToday, ROLE_LABELS, type BloodGroup, type CreateRequestInput, type RequestStatus, type RoleCode } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { recordStatusChange, statusHistory } from '../../lib/history.js';
import { activeUserIds, emailUserLater, notifyUsers } from '../../lib/notify.js';
import { expireUnits } from '../inventory/expiry.js';
import { compatibleStock } from './availability.service.js';

export const REQUESTER_ROLES: RoleCode[] = ['PATIENT', 'HOSPITAL_STAFF'];
export const STAFF_ROLES: RoleCode[] = ['BB_STAFF', 'BB_ADMIN'];

const URGENCY_ORDER = "FIELD(br.urgency, 'Critical', 'Urgent', 'Normal')";

function requestQuery(executor: Knex | Knex.Transaction = db) {
  return executor('blood_requests as br')
    .join('hospitals as h', 'h.id', 'br.hospital_id')
    .join('users as ru', 'ru.id', 'br.requester_id')
    .whereNull('br.deleted_at')
    .select('br.*', 'h.name as hospital_name', 'ru.full_name as requester_name', 'ru.role as requester_role');
}

function toRequest(r: any) {
  return {
    id: r.id as number,
    requestCode: r.request_code as string,
    requesterId: r.requester_id as number,
    requesterName: r.requester_name as string,
    requesterRole: ROLE_LABELS[r.requester_role as RoleCode],
    patientName: r.patient_name as string,
    hospitalId: r.hospital_id as number,
    hospitalName: r.hospital_name as string,
    bloodGroup: r.blood_group as BloodGroup,
    unitsRequested: r.units_requested as number,
    unitsIssued: r.units_issued as number,
    urgency: r.urgency as string,
    requiredDate: r.required_date as string,
    status: r.status as RequestStatus,
    rejectionReason: r.rejection_reason as string | null,
    notes: r.notes as string | null,
    shortageFlagged: Boolean(r.shortage_flagged),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const isStaff = (role: RoleCode) => STAFF_ROLES.includes(role);

function requesterNotice(row: { requester_id: number; request_code: string; id: number }, title: string, body: string, trx: Knex.Transaction) {
  const n = { type: 'REQUEST_STATUS', title: `${row.request_code}: ${title}`, body, link: `/app/requests/${row.id}` };
  return notifyUsers([row.requester_id], n, trx).then(() => n);
}

// ---------- Create (FR-07, UC-05) ----------

export async function create(input: CreateRequestInput, req: Request) {
  const user = req.user!;
  // Hospital staff always request for their own hospital.
  const hospitalId = user.role === 'HOSPITAL_STAFF' ? user.hospitalId : input.hospitalId;
  if (!hospitalId) throw AppError.badRequest('Your account is not linked to a hospital.');
  const hospital = await db('hospitals').where({ id: hospitalId }).first();
  if (!hospital || !hospital.is_active) {
    throw AppError.badRequest('Choose an active hospital.', [{ field: 'hospitalId', message: 'Choose an active hospital' }]);
  }

  await expireUnits();
  const stock = await compatibleStock(input.bloodGroup);
  const available = stock.reduce((s, g) => s + g.availableUnits, 0);
  const shortage = available < input.unitsRequested;

  const id = await db.transaction(async (trx) => {
    const [newId] = await trx('blood_requests').insert({
      request_code: `TMP-${randomUUID().slice(0, 12)}`,
      requester_id: user.id,
      patient_name: input.patientName,
      hospital_id: hospitalId,
      blood_group: input.bloodGroup,
      units_requested: input.unitsRequested,
      urgency: input.urgency,
      required_date: input.requiredDate,
      notes: input.notes ?? null,
      status: 'Pending',
      shortage_flagged: shortage,
    });
    const code = `REQ-${String(newId).padStart(6, '0')}`;
    await trx('blood_requests').where({ id: newId }).update({ request_code: code });
    await recordStatusChange(
      {
        req,
        action: 'REQUEST_CREATED',
        entityType: 'blood_request',
        entityId: newId!,
        from: null,
        to: 'Pending',
        reason: shortage ? `Shortage: ${available} compatible unit(s) available` : null,
        newExtra: { code, ...input, hospitalId, shortage, availableAtCreation: available },
      },
      trx,
    );

    const link = `/app/requests/${newId}`;
    const summary = `${input.unitsRequested} unit(s) of ${input.bloodGroup} for ${hospital.name}, needed by ${input.requiredDate}.`;
    // UC-05 step 5: the administrator is alerted when the request is urgent.
    if (input.urgency !== 'Normal') {
      await notifyUsers(await activeUserIds(['BB_ADMIN'], trx), { type: 'URGENT_REQUEST', title: `${input.urgency} request ${code}`, body: summary, link }, trx);
    }
    // UC-05 3a: stock unavailable, flag a shortage for blood bank staff.
    if (shortage) {
      await notifyUsers(
        await activeUserIds(STAFF_ROLES, trx),
        { type: 'SHORTAGE', title: `Shortage for ${code}`, body: `Only ${available} compatible unit(s) available. ${summary}`, link },
        trx,
      );
    }
    await notifyUsers(await activeUserIds(['BB_STAFF'], trx), { type: 'NEW_REQUEST', title: `New request ${code}`, body: summary, link }, trx);
    return newId!;
  });
  return get(id, req);
}

// ---------- Read (FR-08) ----------

/** FR-14: requests created between two dates (inclusive). */
function byCreatedDate(q: Knex.QueryBuilder, from?: string, to?: string) {
  if (from) q.where('br.created_at', '>=', `${from} 00:00:00`);
  if (to) q.where('br.created_at', '<', db.raw('DATE_ADD(?, INTERVAL 1 DAY)', [to]));
}

export async function listMine(userId: number, filter: { status?: RequestStatus; from?: string; to?: string; page: number; pageSize: number }) {
  const q = requestQuery().where('br.requester_id', userId);
  if (filter.status) q.where('br.status', filter.status);
  byCreatedDate(q, filter.from, filter.to);
  const countRow = await q.clone().clearSelect().count({ total: '*' }).first();
  const rows = await q.orderBy('br.created_at', 'desc').orderBy('br.id', 'desc').limit(filter.pageSize).offset((filter.page - 1) * filter.pageSize);
  return { data: rows.map(toRequest), total: Number(countRow?.total ?? 0), page: filter.page, pageSize: filter.pageSize };
}

/** UC-06 step 1: the queue, most urgent first, then the earliest required date. */
export async function listAll(filter: { status?: RequestStatus; urgency?: string; bloodGroup?: BloodGroup; search?: string; from?: string; to?: string; page: number; pageSize: number }) {
  const q = requestQuery();
  byCreatedDate(q, filter.from, filter.to);
  if (filter.status) q.where('br.status', filter.status);
  if (filter.urgency) q.where('br.urgency', filter.urgency);
  if (filter.bloodGroup) q.where('br.blood_group', filter.bloodGroup);
  if (filter.search) {
    const like = `%${filter.search}%`;
    q.where((w) => void w.where('br.request_code', 'like', like).orWhere('br.patient_name', 'like', like).orWhere('h.name', 'like', like));
  }
  const countRow = await q.clone().clearSelect().count({ total: '*' }).first();
  const rows = await q
    .orderByRaw("FIELD(br.status, 'Pending', 'Approved', 'Fulfilled', 'Rejected')")
    .orderByRaw(URGENCY_ORDER)
    .orderBy('br.required_date', 'asc')
    .orderBy('br.created_at', 'asc')
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  return { data: rows.map(toRequest), total: Number(countRow?.total ?? 0), page: filter.page, pageSize: filter.pageSize };
}

/** One request with its status timeline and issues. Requesters only see their own (404 otherwise). */
export async function get(id: number, req: Request) {
  const row = await requestQuery().where('br.id', id).first();
  const user = req.user!;
  if (!row || (!isStaff(user.role) && row.requester_id !== user.id)) throw AppError.notFound('Request not found.');
  const timeline = await statusHistory('blood_request', id);
  // Units issued for this request; units issued together (same time, staff and recipient) form one issue.
  const issuedUnits = await db('blood_units as bu')
    .join('users as u', 'u.id', 'bu.issued_by')
    .where('bu.request_id', id)
    .orderBy('bu.issued_at', 'asc')
    .orderBy('bu.id', 'asc')
    .select('bu.id', 'bu.unit_code', 'bu.blood_group', 'bu.expiry_date', 'bu.volume_ml', 'bu.issued_at', 'bu.issued_to', 'bu.issued_by as issued_by_id', 'u.full_name as issued_by');
  const issues: { id: number; issuedAt: Date; recipientName: string; issuedBy: string; key: string; units: any[] }[] = [];
  for (const u of issuedUnits as any[]) {
    const key = `${new Date(u.issued_at).getTime()}|${u.issued_by_id}|${u.issued_to}`;
    let issue = issues.find((i) => i.key === key);
    if (!issue) {
      issue = { id: u.id, issuedAt: u.issued_at, recipientName: u.issued_to, issuedBy: u.issued_by, key, units: [] };
      issues.push(issue);
    }
    issue.units.push({ id: u.id, unitCode: u.unit_code, bloodGroup: u.blood_group, expiryDate: u.expiry_date, volumeMl: u.volume_ml });
  }
  return {
    ...toRequest(row),
    timeline: timeline.map((t) => ({ fromStatus: t.fromStatus, toStatus: t.toStatus, note: t.reason, changedAt: t.changedAt, changedBy: t.changedBy })),
    issues: issues.map(({ key: _key, ...i }) => i),
  };
}

// ---------- Approve / reject (FR-09, UC-06) ----------

async function lockRequest(id: number, trx: Knex.Transaction) {
  const row = await trx('blood_requests').where({ id }).whereNull('deleted_at').forUpdate().first();
  if (!row) throw AppError.notFound('Request not found.');
  return row;
}

export async function approve(id: number, req: Request) {
  let notice: Awaited<ReturnType<typeof requesterNotice>> | null = null;
  let requesterId = 0;
  await db.transaction(async (trx) => {
    const row = await lockRequest(id, trx);
    if (row.status !== 'Pending') throw AppError.conflict(`Only Pending requests can be approved (this one is ${row.status}).`);
    await trx('blood_requests').where({ id }).update({ status: 'Approved' });
    await recordStatusChange({ req, action: 'REQUEST_APPROVED', entityType: 'blood_request', entityId: id, from: 'Pending', to: 'Approved' }, trx);
    notice = await requesterNotice(row, 'approved', 'Your blood request was approved. Units will be issued shortly.', trx);
    requesterId = row.requester_id;
  });
  if (notice) emailUserLater(requesterId, notice);
  return get(id, req);
}

export async function reject(id: number, reason: string, req: Request) {
  let notice: Awaited<ReturnType<typeof requesterNotice>> | null = null;
  let requesterId = 0;
  await db.transaction(async (trx) => {
    const row = await lockRequest(id, trx);
    if (row.status === 'Fulfilled' || row.status === 'Rejected') throw AppError.conflict(`This request is already ${row.status}.`);
    if (row.units_issued > 0) throw AppError.conflict('Units have already been issued for this request, so it cannot be rejected.');
    await trx('blood_requests').where({ id }).update({ status: 'Rejected', rejection_reason: reason });
    await recordStatusChange({ req, action: 'REQUEST_REJECTED', entityType: 'blood_request', entityId: id, from: row.status, to: 'Rejected', reason }, trx);
    notice = await requesterNotice(row, 'rejected', `Your blood request was rejected. Reason: ${reason}`, trx);
    requesterId = row.requester_id;
  });
  if (notice) emailUserLater(requesterId, notice);
  return get(id, req);
}

// ---------- Issue (FR-09, UC-06 steps 3 to 5) ----------

/** Compatible Available, unexpired units, earliest expiry first (same group first on a tie). */
function issuableUnits(recipient: BloodGroup, executor: Knex | Knex.Transaction) {
  return executor('blood_units as u')
    .whereIn('u.blood_group', COMPATIBLE_DONORS[recipient])
    .where('u.status', 'Available')
    .where('u.expiry_date', '>=', localToday())
    .orderBy('u.expiry_date', 'asc')
    .orderByRaw('u.blood_group = ? DESC', [recipient])
    .orderBy('u.id', 'asc')
    .select('u.id', 'u.unit_code', 'u.blood_group', 'u.expiry_date', 'u.volume_ml');
}

/** UC-06 step 3: the units the system would issue now, for staff to review. */
export async function issuePreview(id: number, units: number | undefined, req: Request) {
  const request = await get(id, req);
  await expireUnits();
  const outstanding = request.unitsRequested - request.unitsIssued;
  const wanted = Math.min(units ?? outstanding, outstanding);
  const rows = wanted > 0 ? await issuableUnits(request.bloodGroup, db).limit(wanted) : [];
  const totalCompatible = (await compatibleStock(request.bloodGroup)).reduce((s, g) => s + g.availableUnits, 0);
  return {
    outstanding,
    totalCompatible,
    units: rows.map((u: any) => ({ id: u.id, unitCode: u.unit_code, bloodGroup: u.blood_group, expiryDate: u.expiry_date, volumeMl: u.volume_ml })),
  };
}

export async function issue(id: number, units: number, recipientName: string, req: Request) {
  await expireUnits();
  let notice: Awaited<ReturnType<typeof requesterNotice>> | null = null;
  let requesterId = 0;
  await db.transaction(async (trx) => {
    const row = await lockRequest(id, trx);
    if (row.status !== 'Approved') throw AppError.conflict(`Units can only be issued for Approved requests (this one is ${row.status}).`);
    const outstanding = row.units_requested - row.units_issued;
    if (units > outstanding) {
      throw AppError.badRequest(`Only ${outstanding} unit(s) are still needed.`, [{ field: 'units', message: `At most ${outstanding}` }]);
    }
    // Lock the chosen units; rows another transaction just issued no longer match.
    const chosen: any[] = await issuableUnits(row.blood_group, trx).limit(units).forUpdate('u');
    if (chosen.length < units) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${chosen.length} compatible unit(s) are available. Issue fewer units or keep the request pending.`, {
        available: chosen.length,
      });
    }
    const ids = chosen.map((u) => u.id);
    const issuedAt = new Date();
    issuedAt.setMilliseconds(0);
    const updated = await trx('blood_units')
      .whereIn('id', ids)
      .where('status', 'Available')
      .update({ status: 'Issued', request_id: id, issued_by: req.user!.id, issued_at: issuedAt, issued_to: recipientName });
    if (updated !== units) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Stock changed while issuing. Please try again.');
    for (const unit of chosen) {
      await recordStatusChange(
        { req, action: 'UNIT_ISSUED', entityType: 'blood_unit', entityId: unit.id, from: 'Available', to: 'Issued', reason: `Issued for ${row.request_code}`, oldExtra: { unitCode: unit.unit_code } },
        trx,
      );
    }

    const issuedTotal = row.units_issued + units;
    const fulfilled = issuedTotal === row.units_requested;
    await trx('blood_requests')
      .where({ id })
      .update({ units_issued: issuedTotal, status: fulfilled ? 'Fulfilled' : 'Approved' });
    await recordStatusChange(
      {
        req,
        action: 'BLOOD_ISSUED',
        entityType: 'blood_request',
        entityId: id,
        from: row.status,
        to: fulfilled ? 'Fulfilled' : 'Approved',
        reason: `Issued ${units} unit(s): ${chosen.map((u) => u.unit_code).join(', ')}`,
        oldExtra: { unitsIssued: row.units_issued },
        newExtra: { unitsIssued: issuedTotal, unitCodes: chosen.map((u) => u.unit_code), recipientName },
      },
      trx,
    );
    notice = await requesterNotice(
      row,
      fulfilled ? 'fulfilled' : 'partly issued',
      fulfilled
        ? `All ${row.units_requested} unit(s) have been issued to ${recipientName}.`
        : `${issuedTotal} of ${row.units_requested} unit(s) have been issued to ${recipientName}. The rest will follow when stock is available.`,
      trx,
    );
    requesterId = row.requester_id;
  });
  if (notice) emailUserLater(requesterId, notice);
  return get(id, req);
}
