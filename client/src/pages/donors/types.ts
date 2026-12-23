/** Donor profile as returned by /api/donors (FR-03, FR-04). */
import type { BloodGroup, EligibilityResult, EligibilityStatus, Gender } from '@bbms/shared';

export interface Donor {
  id: number;
  userId: number;
  donorCode: string;
  fullName: string;
  email: string;
  username: string;
  phone: string;
  gender: Gender;
  dateOfBirth: string;
  weightKg: number;
  bloodGroup: BloodGroup;
  address: string;
  city: string;
  lastDonationDate: string | null;
  lastDonationConfirmed: boolean;
  screeningFlagged: boolean;
  screeningFlaggedAt: string | null;
  screeningFlagClearedReason: string | null;
  screeningFlagClearedAt: string | null;
  eligibilityStatus: EligibilityStatus;
  eligibilityReason: string | null;
  nextEligibleDate: string | null;
  eligibilityCheckedAt: string | null;
  donationCount: number;
  accountActive: boolean;
  createdAt: string;
}

export interface DonorDetail extends Donor {
  eligibility: EligibilityResult & { needsLastDonationConfirmation: boolean };
}

/** Formats a 'YYYY-MM-DD' date without shifting it by time zone. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { dateStyle: 'medium' });
}
