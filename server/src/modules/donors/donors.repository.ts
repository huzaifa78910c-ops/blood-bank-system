/**
 * SQL for donor profiles (FR-03). A donor profile belongs to one user
 * account with the Donor role; name and phone live on the user row.
 */
import type { Knex } from 'knex';
import type { BloodGroup, DonorListQuery, EligibilityStatus, Gender } from '@bbms/shared';
import { db } from '../../db/knex.js';

export interface DonorRow {
  id: number;
  user_id: number;
  donor_code: string;
  gender: Gender;
  date_of_birth: string;
  weight_kg: string | number;
  blood_group: BloodGroup;
  phone: string;
  address: string;
  city: string;
  last_donation_date: string | null;
  last_donation_confirmed: number | boolean;
  screening_flagged: number | boolean;
  screening_flagged_at: Date | null;
  screening_flag_cleared_reason: string | null;
  screening_flag_cleared_at: Date | null;
  eligibility_status: EligibilityStatus;
  eligibility_reason: string | null;
  next_eligible_date: string | null;
  eligibility_checked_at: Date | null;
  created_at: Date;
  updated_at: Date;
  full_name: string;
  email: string;
  username: string;
  is_active: number | boolean;
  donation_count: number;
}

export function donorQuery(executor: Knex | Knex.Transaction = db) {
  return executor('donors as d')
    .join('users as u', 'u.id', 'd.user_id')
    .whereNull('d.deleted_at')
    .whereNull('u.deleted_at')
    .select(
      'd.*',
      'u.full_name',
      'u.email',
      'u.username',
      'u.is_active',
      executor.raw('(SELECT COUNT(*) FROM donations dn WHERE dn.donor_id = d.id) as donation_count'),
    );
}

export async function findDonorById(id: number, executor: Knex | Knex.Transaction = db): Promise<DonorRow | undefined> {
  return donorQuery(executor).where('d.id', id).first();
}

export async function findDonorByUserId(userId: number, executor: Knex | Knex.Transaction = db): Promise<DonorRow | undefined> {
  return donorQuery(executor).where('d.user_id', userId).first();
}

export async function listDonors(filter: DonorListQuery) {
  const q = donorQuery();
  if (filter.search) {
    const like = `%${filter.search}%`;
    q.where((w) => void w.where('u.full_name', 'like', like).orWhere('d.donor_code', 'like', like).orWhere('d.phone', 'like', like));
  }
  if (filter.bloodGroup) q.where('d.blood_group', filter.bloodGroup);
  if (filter.city) q.where('d.city', 'like', `%${filter.city}%`);
  if (filter.eligibility) q.where('d.eligibility_status', filter.eligibility);

  const countRow = await q.clone().clearSelect().clearOrder().count({ total: '*' }).first();
  const rows: DonorRow[] = await q
    // Newest donors first, so a donor who has just registered is at the top.
    .orderBy('d.created_at', 'desc')
    .orderBy('d.id', 'desc')
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  return { total: Number(countRow?.total ?? 0), rows };
}

/** API shape of a donor profile. */
export function toDonor(row: DonorRow) {
  return {
    id: row.id,
    userId: row.user_id,
    donorCode: row.donor_code,
    fullName: row.full_name,
    email: row.email,
    username: row.username,
    phone: row.phone,
    gender: row.gender,
    dateOfBirth: row.date_of_birth,
    weightKg: Number(row.weight_kg),
    bloodGroup: row.blood_group,
    address: row.address,
    city: row.city,
    lastDonationDate: row.last_donation_date,
    lastDonationConfirmed: Boolean(row.last_donation_confirmed),
    screeningFlagged: Boolean(row.screening_flagged),
    screeningFlaggedAt: row.screening_flagged_at,
    screeningFlagClearedReason: row.screening_flag_cleared_reason,
    screeningFlagClearedAt: row.screening_flag_cleared_at,
    eligibilityStatus: row.eligibility_status,
    eligibilityReason: row.eligibility_reason,
    nextEligibleDate: row.next_eligible_date,
    eligibilityCheckedAt: row.eligibility_checked_at,
    donationCount: Number(row.donation_count),
    accountActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
