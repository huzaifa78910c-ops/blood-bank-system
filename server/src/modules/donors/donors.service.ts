/**
 * FR-03 donor registration and profile, FR-04 / UC-02 eligibility check.
 *
 * - A signed-in user with the Donor role creates and updates their own
 *   profile; the system assigns a unique Donor ID (DNR-000001).
 * - Blood Bank Staff and Administrators search donors, correct profiles,
 *   confirm the last donation date (UC-02 2a) and run the check.
 * - Only a Blood Bank Administrator can clear a failed-screening flag.
 *
 * Eligibility is decided by evaluateEligibility() in @bbms/shared using the
 * rule values from system settings, and the result is saved on the donor
 * record (UC-02 post-condition). Every change is audited, in the same
 * transaction as the change itself.
 */
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { Knex } from 'knex';
import {
  evaluateEligibility,
  localToday,
  type DonorListQuery,
  type DonorProfileInput,
  type EligibilityResult,
  type EligibilityRules,
} from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';
import { activeUserIds, notifyUsers } from '../../lib/notify.js';
import { getNumberSetting, getOrgName } from '../../lib/settings.js';
import {
  findDonorById,
  findDonorByUserId,
  listDonors,
  toDonor,
  type DonorRow,
} from './donors.repository.js';

export async function eligibilityRules(): Promise<EligibilityRules> {
  return {
    minAge: await getNumberSetting('min_donor_age'),
    maxAge: await getNumberSetting('max_donor_age'),
    minWeightKg: await getNumberSetting('min_donor_weight_kg'),
    minIntervalDays: await getNumberSetting('min_donation_interval_days'),
  };
}

export async function evaluateRow(row: DonorRow): Promise<EligibilityResult> {
  return evaluateEligibility(
    {
      dateOfBirth: row.date_of_birth,
      weightKg: Number(row.weight_kg),
      lastDonationDate: row.last_donation_date,
      screeningFlagged: Boolean(row.screening_flagged),
    },
    await eligibilityRules(),
    localToday(),
  );
}

const reasonText = (r: EligibilityResult) => (r.eligible ? null : r.reasons.join(' ').slice(0, 255));

/** Saves the eligibility result on the donor row (UC-02 post-condition). */
async function saveEligibility(donorId: number, result: EligibilityResult, executor: Knex | Knex.Transaction) {
  await executor('donors').where({ id: donorId }).update({
    eligibility_status: result.status,
    eligibility_reason: reasonText(result),
    next_eligible_date: result.nextEligibleDate,
    eligibility_checked_at: executor.fn.now(),
  });
}

/**
 * Re-evaluates a donor (rules depend on today's date and on settings) and
 * stores the result when it differs from what is saved, so lists and
 * searches by eligibility stay correct.
 */
async function refresh(row: DonorRow): Promise<{ row: DonorRow; eligibility: EligibilityResult }> {
  const eligibility = await evaluateRow(row);
  const changed =
    row.eligibility_status !== eligibility.status ||
    row.next_eligible_date !== eligibility.nextEligibleDate ||
    row.eligibility_reason !== reasonText(eligibility);
  if (changed) {
    await saveEligibility(row.id, eligibility, db);
    row = (await findDonorById(row.id))!;
  }
  return { row, eligibility };
}

function view(row: DonorRow, eligibility: EligibilityResult) {
  return {
    ...toDonor(row),
    eligibility: {
      ...eligibility,
      // UC-02 2a: the donor never had a confirmed last donation date.
      needsLastDonationConfirmation: !row.last_donation_confirmed,
    },
  };
}

async function getRowOrThrow(id: number) {
  const row = await findDonorById(id);
  if (!row) throw AppError.notFound('Donor not found.');
  return row;
}

function profileSnapshot(row: DonorRow) {
  const d = toDonor(row);
  return {
    fullName: d.fullName,
    phone: d.phone,
    gender: d.gender,
    dateOfBirth: d.dateOfBirth,
    weightKg: d.weightKg,
    bloodGroup: d.bloodGroup,
    address: d.address,
    city: d.city,
    lastDonationDate: d.lastDonationDate,
  };
}

// ---------- Donor self-service ----------

export async function getMine(userId: number) {
  const row = await findDonorByUserId(userId);
  if (!row) throw new AppError(404, 'PROFILE_REQUIRED', 'Please complete your donor profile.');
  const { row: fresh, eligibility } = await refresh(row);
  return view(fresh, eligibility);
}

export async function createMine(userId: number, input: DonorProfileInput, req: Request) {
  if (await findDonorByUserId(userId)) throw AppError.conflict('You already have a donor profile.');

  const id = await db.transaction(async (trx) => {
    await trx('users').where({ id: userId }).update({ full_name: input.fullName, phone: input.phone });
    const [newId] = await trx('donors').insert({
      user_id: userId,
      donor_code: `TMP-${randomUUID().slice(0, 12)}`,
      gender: input.gender,
      date_of_birth: input.dateOfBirth,
      weight_kg: input.weightKg,
      blood_group: input.bloodGroup,
      phone: input.phone,
      address: input.address,
      city: input.city,
      last_donation_date: input.lastDonationDate ?? null,
      // A self-declared date still needs staff confirmation (UC-02 2a).
      last_donation_confirmed: false,
    });
    // Unique Donor ID derived from the row id, e.g. DNR-000042.
    const donorCode = `DNR-${String(newId).padStart(6, '0')}`;
    await trx('donors').where({ id: newId }).update({ donor_code: donorCode });

    const row = (await findDonorById(newId!, trx))!;
    await saveEligibility(newId!, await evaluateRow(row), trx);
    await recordAudit(
      { req, action: 'DONOR_PROFILE_CREATED', entityType: 'donor', entityId: newId, newValues: { donorCode, ...input } },
      trx,
    );
    // Tell blood bank staff and administrators about the new donor (bell icon).
    await notifyUsers(
      await activeUserIds(['BB_STAFF', 'BB_ADMIN'], trx),
      {
        type: 'NEW_DONOR',
        title: `New donor registered: ${input.fullName} (${input.bloodGroup})`,
        body: `Donor ID ${donorCode}, ${input.city}. Open the record to confirm details and check eligibility.`,
        link: `/app/donors/${newId}`,
      },
      trx,
    );
    return newId!;
  });
  const row = (await findDonorById(id))!;
  return view(row, await evaluateRow(row));
}

export async function updateMine(userId: number, input: DonorProfileInput, req: Request) {
  const row = await findDonorByUserId(userId);
  if (!row) throw new AppError(404, 'PROFILE_REQUIRED', 'Please complete your donor profile.');

  if (input.bloodGroup !== row.blood_group && Number(row.donation_count) > 0) {
    throw AppError.badRequest('Your blood group was verified when you donated. Please ask blood bank staff to change it.', [
      { field: 'bloodGroup', message: 'Verified at donation; ask blood bank staff to change it' },
    ]);
  }
  const requested = input.lastDonationDate ?? null;
  if (row.last_donation_confirmed && requested !== row.last_donation_date) {
    throw AppError.badRequest('Your last donation date was confirmed by blood bank staff and cannot be changed here.', [
      { field: 'lastDonationDate', message: 'Confirmed by blood bank staff; cannot be changed' },
    ]);
  }
  return applyProfileUpdate(row, input, { setLastDonation: !row.last_donation_confirmed }, req);
}

// ---------- Staff ----------

export async function list(filter: DonorListQuery) {
  const { total, rows } = await listDonors(filter);
  return { data: rows.map(toDonor), total, page: filter.page, pageSize: filter.pageSize };
}

export async function get(id: number) {
  const { row, eligibility } = await refresh(await getRowOrThrow(id));
  return view(row, eligibility);
}

/** Staff edit; the last donation date is changed only through confirmLastDonation. */
export async function update(id: number, input: DonorProfileInput, req: Request) {
  return applyProfileUpdate(await getRowOrThrow(id), input, { setLastDonation: false }, req);
}

async function applyProfileUpdate(row: DonorRow, input: DonorProfileInput, opts: { setLastDonation: boolean }, req: Request) {
  const before = profileSnapshot(row);
  await db.transaction(async (trx) => {
    await trx('users').where({ id: row.user_id }).update({ full_name: input.fullName, phone: input.phone });
    await trx('donors')
      .where({ id: row.id })
      .update({
        gender: input.gender,
        date_of_birth: input.dateOfBirth,
        weight_kg: input.weightKg,
        blood_group: input.bloodGroup,
        phone: input.phone,
        address: input.address,
        city: input.city,
        ...(opts.setLastDonation ? { last_donation_date: input.lastDonationDate ?? null } : {}),
      });
    const updated = (await findDonorById(row.id, trx))!;
    await saveEligibility(row.id, await evaluateRow(updated), trx);
    await recordAudit(
      {
        req,
        action: 'DONOR_PROFILE_UPDATED',
        entityType: 'donor',
        entityId: row.id,
        oldValues: before,
        newValues: profileSnapshot(updated),
      },
      trx,
    );
  });
  const fresh = (await findDonorById(row.id))!;
  return view(fresh, await evaluateRow(fresh));
}

/** UC-02 2a: staff record the confirmed last donation date (null = never donated). */
export async function confirmLastDonation(id: number, lastDonationDate: string | null, req: Request) {
  const row = await getRowOrThrow(id);
  if (lastDonationDate && lastDonationDate <= row.date_of_birth) {
    throw AppError.badRequest('Last donation date must be after the date of birth.', [
      { field: 'lastDonationDate', message: 'Must be after the date of birth' },
    ]);
  }
  await db.transaction(async (trx) => {
    await trx('donors').where({ id }).update({ last_donation_date: lastDonationDate, last_donation_confirmed: true });
    const updated = (await findDonorById(id, trx))!;
    await saveEligibility(id, await evaluateRow(updated), trx);
    await recordAudit(
      {
        req,
        action: 'DONOR_LAST_DONATION_CONFIRMED',
        entityType: 'donor',
        entityId: id,
        oldValues: { lastDonationDate: row.last_donation_date, confirmed: Boolean(row.last_donation_confirmed) },
        newValues: { lastDonationDate, confirmed: true },
      },
      trx,
    );
  });
  return get(id);
}

/** UC-02 "Check Eligibility": evaluates, saves and audits the result. */
export async function checkEligibility(id: number, req: Request) {
  const row = await getRowOrThrow(id);
  const eligibility = await evaluateRow(row);
  await db.transaction(async (trx) => {
    await saveEligibility(id, eligibility, trx);
    await recordAudit(
      {
        req,
        action: 'ELIGIBILITY_CHECKED',
        entityType: 'donor',
        entityId: id,
        newValues: { status: eligibility.status, reasons: eligibility.reasons, nextEligibleDate: eligibility.nextEligibleDate },
      },
      trx,
    );
  });
  return view((await findDonorById(id))!, eligibility);
}

export async function checkMyEligibility(userId: number, req: Request) {
  const row = await findDonorByUserId(userId);
  if (!row) throw new AppError(404, 'PROFILE_REQUIRED', 'Please complete your donor profile.');
  return checkEligibility(row.id, req);
}

/** Blood Bank Administrator clears a failed-screening flag after review. */
export async function clearScreeningFlag(id: number, reason: string, req: Request) {
  const row = await getRowOrThrow(id);
  if (!row.screening_flagged) throw AppError.conflict('This donor is not flagged.');
  await db.transaction(async (trx) => {
    await trx('donors').where({ id }).update({
      screening_flagged: false,
      screening_flag_cleared_reason: reason,
      screening_flag_cleared_by: req.user!.id,
      screening_flag_cleared_at: trx.fn.now(),
    });
    const updated = (await findDonorById(id, trx))!;
    await saveEligibility(id, await evaluateRow(updated), trx);
    await recordAudit(
      {
        req,
        action: 'SCREENING_FLAG_CLEARED',
        entityType: 'donor',
        entityId: id,
        oldValues: { screeningFlagged: true },
        newValues: { screeningFlagged: false, reason },
      },
      trx,
    );
  });
  return get(id);
}

/**
 * FR-13: the donor's own donation history and next eligible date.
 * Only the donor's own rows; staff-only details (who recorded it, what
 * happened to the unit, screening notes) are left out.
 */
export async function myDonations(userId: number) {
  const row = await findDonorByUserId(userId);
  if (!row) throw new AppError(404, 'PROFILE_REQUIRED', 'Please complete your donor profile.');
  const { row: fresh, eligibility } = await refresh(row);
  const rows = await db('donations as dn')
    .leftJoin('donation_camps as c', 'c.id', 'dn.camp_id')
    .leftJoin('blood_units as u', 'u.donation_id', 'dn.id')
    .where('dn.donor_id', fresh.id)
    .orderBy('dn.donation_date', 'desc')
    .orderBy('dn.id', 'desc')
    .select('dn.id', 'dn.donation_date', 'dn.volume_ml', 'dn.screening_result', 'c.name as camp_name', 'u.unit_code');
  const orgName = await getOrgName();
  const accepted = rows.filter((r: any) => r.screening_result === 'Passed');
  return {
    donor: view(fresh, eligibility),
    summary: {
      totalDonations: rows.length,
      acceptedDonations: accepted.length,
      totalVolumeMl: accepted.reduce((s: number, r: any) => s + Number(r.volume_ml), 0),
      firstDonation: rows.length ? rows[rows.length - 1].donation_date : null,
      lastDonation: fresh.last_donation_date,
      nextEligibleDate: eligibility.nextEligibleDate,
      eligible: eligibility.eligible,
    },
    data: rows.map((r: any) => ({
      id: r.id,
      donationDate: r.donation_date,
      volumeMl: r.volume_ml,
      screeningResult: r.screening_result,
      bloodBank: r.camp_name ?? orgName, // where the donation was made
      unitCode: r.unit_code,
    })),
  };
}
