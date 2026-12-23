/**
 * FR-05 / UC-03: record a donation and its screening result.
 *
 * In one transaction, with the donor row locked:
 *   1. The donor must exist, have an active account and be eligible on the
 *      donation date (UC-03 2a); otherwise the donation is blocked.
 *   2. The blood group must match the donor record (UC-03 step 2).
 *   3. Volume must be inside the configured range; the unit ID must be new
 *      (UC-03 3a; also enforced by a UNIQUE index).
 *   4. Passed screening: the unit enters stock as Available with
 *      expiry = donation date + shelf life. Failed screening: the unit is
 *      recorded as Discarded, never enters stock, and the donor is flagged
 *      (UC-03 4a).
 *   5. The donor's last donation date is updated and confirmed, and
 *      eligibility is re-evaluated and saved.
 * Everything is audited in the same transaction.
 */
import type { Request } from 'express';
import type { Knex } from 'knex';
import { addDays, evaluateEligibility, localToday, type RecordDonationInput } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';
import { recordStatusChange } from '../../lib/history.js';
import { getNumberSetting } from '../../lib/settings.js';
import { findDonorById } from '../donors/donors.repository.js';
import { eligibilityRules, evaluateRow } from '../donors/donors.service.js';

const isDuplicate = (err: unknown) => (err as { code?: string })?.code === 'ER_DUP_ENTRY';

async function assertUnitCodeFree(unitCode: string, executor: Knex | Knex.Transaction) {
  const existing = await executor('blood_units').where({ unit_code: unitCode }).first('id');
  if (existing) {
    throw new AppError(409, 'DUPLICATE_UNIT_ID', `Unit ID ${unitCode} is already recorded.`, [
      { field: 'unitCode', message: 'This unit ID is already recorded' },
    ]);
  }
}

export async function recordDonation(input: RecordDonationInput, req: Request) {
  const [minVolume, maxVolume, shelfLife] = await Promise.all([
    getNumberSetting('min_volume_ml'),
    getNumberSetting('max_volume_ml'),
    getNumberSetting('unit_shelf_life_days'),
  ]);
  if (input.volumeMl < minVolume || input.volumeMl > maxVolume) {
    throw AppError.badRequest(`Volume must be between ${minVolume} and ${maxVolume} mL.`, [
      { field: 'volumeMl', message: `Must be ${minVolume} to ${maxVolume} mL` },
    ]);
  }
  const rules = await eligibilityRules();
  const today = localToday();

  try {
    const donationId = await db.transaction(async (trx) => {
      // Lock the donor so two donations for the same person cannot pass the interval rule together.
      const locked = await trx('donors').where({ id: input.donorId }).whereNull('deleted_at').forUpdate().first('id');
      if (!locked) throw AppError.notFound('Donor not found.');
      const donor = await findDonorById(input.donorId, trx);
      if (!donor) throw AppError.notFound('Donor not found.');
      if (!donor.is_active) throw AppError.conflict('This donor account is deactivated.');

      if (input.donationDate < donor.date_of_birth) {
        throw AppError.badRequest('Donation date is before the donor was born.', [{ field: 'donationDate', message: 'Before date of birth' }]);
      }

      const eligibility = evaluateEligibility(
        {
          dateOfBirth: donor.date_of_birth,
          weightKg: Number(donor.weight_kg),
          lastDonationDate: donor.last_donation_date,
          screeningFlagged: Boolean(donor.screening_flagged),
        },
        rules,
        input.donationDate,
      );
      if (!eligibility.eligible) {
        throw new AppError(409, 'DONOR_NOT_ELIGIBLE', `Donor is not eligible: ${eligibility.reasons.join(' ')}`, {
          reasons: eligibility.reasons,
          nextEligibleDate: eligibility.nextEligibleDate,
        });
      }

      if (input.bloodGroup !== donor.blood_group) {
        throw new AppError(409, 'BLOOD_GROUP_MISMATCH', `The donor record says ${donor.blood_group}. Correct the donor profile first if the group is wrong.`, [
          { field: 'bloodGroup', message: `Donor record says ${donor.blood_group}` },
        ]);
      }

      await assertUnitCodeFree(input.unitCode, trx);

      // FR-16: a donation can be recorded against a camp held on the same day.
      if (input.campId) {
        const camp = await trx('donation_camps').where({ id: input.campId }).whereNull('deleted_at').forShare().first('camp_date', 'status');
        if (!camp) throw AppError.badRequest('Unknown donation camp.', [{ field: 'campId', message: 'Unknown camp' }]);
        if (camp.status === 'Cancelled') throw AppError.badRequest('This camp was cancelled.', [{ field: 'campId', message: 'Camp was cancelled' }]);
        if (camp.camp_date !== input.donationDate) {
          throw AppError.badRequest('The donation date must be the camp date.', [{ field: 'campId', message: `Camp was held on ${camp.camp_date}` }]);
        }
      }

      const passed = input.screeningResult === 'Passed';
      const [newDonationId] = await trx('donations').insert({
        donor_id: donor.id,
        camp_id: input.campId ?? null,
        donation_date: input.donationDate,
        volume_ml: input.volumeMl,
        screening_result: input.screeningResult,
        screening_notes: input.screeningNotes ?? null,
        recorded_by: req.user!.id,
        screened_by: req.user!.id,
      });

      const expiryDate = addDays(input.donationDate, shelfLife);
      // A back-dated donation whose shelf life is already over goes straight to Expired.
      const status = !passed ? 'Discarded' : expiryDate < today ? 'Expired' : 'Available';
      const discardReason = passed ? null : `Failed screening: ${input.screeningNotes}`.slice(0, 255);
      const [unitId] = await trx('blood_units').insert({
        unit_code: input.unitCode,
        donation_id: newDonationId,
        blood_group: donor.blood_group,
        collection_date: input.donationDate,
        expiry_date: expiryDate,
        volume_ml: input.volumeMl,
        status,
        discard_reason: discardReason,
      });
      await recordStatusChange(
        {
          req,
          action: 'UNIT_CREATED',
          entityType: 'blood_unit',
          entityId: unitId!,
          from: null,
          to: status,
          reason: passed ? (status === 'Expired' ? 'Recorded after expiry date' : 'Passed screening') : discardReason,
          newExtra: { unitCode: input.unitCode, donationId: newDonationId },
        },
        trx,
      );

      // Donor: last donation date, failed-screening flag, eligibility.
      const lastDonation =
        donor.last_donation_date && donor.last_donation_date > input.donationDate ? donor.last_donation_date : input.donationDate;
      await trx('donors')
        .where({ id: donor.id })
        .update({
          last_donation_date: lastDonation,
          last_donation_confirmed: true,
          ...(passed
            ? {}
            : {
                screening_flagged: true,
                screening_flagged_at: trx.fn.now(),
                screening_flag_cleared_reason: null,
                screening_flag_cleared_by: null,
                screening_flag_cleared_at: null,
              }),
        });
      const updated = (await findDonorById(donor.id, trx))!;
      const after = await evaluateRow(updated);
      await trx('donors').where({ id: donor.id }).update({
        eligibility_status: after.status,
        eligibility_reason: after.eligible ? null : after.reasons.join(' ').slice(0, 255),
        next_eligible_date: after.nextEligibleDate,
        eligibility_checked_at: trx.fn.now(),
      });

      await recordAudit(
        {
          req,
          action: 'DONATION_RECORDED',
          entityType: 'donation',
          entityId: newDonationId,
          newValues: {
            donorCode: donor.donor_code,
            donationDate: input.donationDate,
            volumeMl: input.volumeMl,
            unitCode: input.unitCode,
            screeningResult: input.screeningResult,
            unitStatus: status,
            expiryDate,
            campId: input.campId ?? null,
          },
        },
        trx,
      );
      if (!passed) {
        await recordAudit(
          { req, action: 'DONOR_SCREENING_FLAGGED', entityType: 'donor', entityId: donor.id, newValues: { donationId: newDonationId } },
          trx,
        );
      }
      return newDonationId!;
    });
    return getDonation(donationId);
  } catch (err) {
    // Two staff saving the same unit ID at the same moment: the UNIQUE index decides.
    if (isDuplicate(err)) {
      throw new AppError(409, 'DUPLICATE_UNIT_ID', `Unit ID ${input.unitCode} is already recorded.`, [
        { field: 'unitCode', message: 'This unit ID is already recorded' },
      ]);
    }
    throw err;
  }
}

function donationQuery() {
  return db('donations as dn')
    .join('donors as d', 'd.id', 'dn.donor_id')
    .join('users as du', 'du.id', 'd.user_id')
    .leftJoin('blood_units as u', 'u.donation_id', 'dn.id')
    .leftJoin('users as ru', 'ru.id', 'dn.recorded_by')
    .leftJoin('donation_camps as dc', 'dc.id', 'dn.camp_id')
    .select(
      'dn.id',
      'dn.donation_date',
      'dn.volume_ml',
      'dn.screening_result',
      'dn.screening_notes',
      'dn.camp_id',
      'dc.name as camp_name',
      'dn.created_at',
      'd.id as donor_id',
      'd.donor_code',
      'du.full_name as donor_name',
      'd.blood_group',
      'u.id as unit_id',
      'u.unit_code',
      'u.status as unit_status',
      'u.expiry_date',
      'ru.full_name as recorded_by_name',
    );
}

function toDonation(r: any) {
  return {
    id: r.id,
    donationDate: r.donation_date,
    volumeMl: r.volume_ml,
    screeningResult: r.screening_result,
    screeningNotes: r.screening_notes,
    campId: r.camp_id,
    campName: r.camp_name,
    donorId: r.donor_id,
    donorCode: r.donor_code,
    donorName: r.donor_name,
    bloodGroup: r.blood_group,
    unitId: r.unit_id,
    unitCode: r.unit_code,
    unitStatus: r.unit_status,
    expiryDate: r.expiry_date,
    recordedBy: r.recorded_by_name,
    createdAt: r.created_at,
  };
}

export async function getDonation(id: number) {
  const row = await donationQuery().where('dn.id', id).first();
  if (!row) throw AppError.notFound('Donation not found.');
  return toDonation(row);
}

export async function listDonations(filter: {
  donorId?: number;
  screeningResult?: 'Passed' | 'Failed';
  from?: string;
  to?: string;
  search?: string;
  page: number;
  pageSize: number;
}) {
  const q = donationQuery();
  // The total only needs the donations table (every donation has one donor, user and group),
  // plus the joins the text search uses.
  const countQ = db('donations as dn');
  for (const query of [q, countQ]) {
    if (filter.donorId) query.where('dn.donor_id', filter.donorId);
    if (filter.screeningResult) query.where('dn.screening_result', filter.screeningResult);
    if (filter.from) query.where('dn.donation_date', '>=', filter.from);
    if (filter.to) query.where('dn.donation_date', '<=', filter.to);
  }
  if (filter.search) {
    const like = `%${filter.search}%`;
    countQ.join('donors as d', 'd.id', 'dn.donor_id').join('users as du', 'du.id', 'd.user_id').leftJoin('blood_units as u', 'u.donation_id', 'dn.id');
    for (const query of [q, countQ]) {
      query.where((w) => void w.where('u.unit_code', 'like', like).orWhere('d.donor_code', 'like', like).orWhere('du.full_name', 'like', like));
    }
  }
  const countRow = await countQ.clone().count({ total: '*' }).first();
  // NFR-01: pick the page's ids from the donations table first (uses the date index),
  // then load the joined rows for just those ids.
  const ids = await countQ
    .clone()
    .orderBy('dn.donation_date', 'desc')
    .orderBy('dn.id', 'desc')
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize)
    .pluck('dn.id');
  const rows = ids.length ? await q.whereIn('dn.id', ids).orderBy('dn.donation_date', 'desc').orderBy('dn.id', 'desc') : [];
  return { data: rows.map(toDonation), total: Number(countRow?.total ?? 0), page: filter.page, pageSize: filter.pageSize };
}
