/**
 * Read-only reference data: the 8 blood groups and the red-cell
 * compatibility chart (COMPATIBLE_DONORS in packages/shared, SRS section 1.5).
 */
import { BLOOD_GROUPS, COMPATIBLE_DONORS } from '@bbms/shared';

export interface BloodGroupWithDonors {
  id: number;
  code: string;
  canReceiveFrom: string[];
}

export async function listBloodGroupsWithCompatibility(): Promise<BloodGroupWithDonors[]> {
  return BLOOD_GROUPS.map((code, i) => ({
    id: i + 1,
    code,
    canReceiveFrom: BLOOD_GROUPS.filter((donor) => COMPATIBLE_DONORS[code].includes(donor)),
  }));
}
