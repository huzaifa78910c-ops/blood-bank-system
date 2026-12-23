/**
 * FR-10 / UC-07 availability: for a recipient blood group, the Available,
 * unexpired units of every compatible donor group (COMPATIBLE_DONORS),
 * the exact group first, with the nearest expiry date. One indexed query.
 */
import type { Knex } from 'knex';
import { COMPATIBLE_DONORS, localToday, type BloodGroup } from '@bbms/shared';
import { db } from '../../db/knex.js';

export interface AvailabilityRow {
  bloodGroup: BloodGroup;
  exactMatch: boolean;
  availableUnits: number;
  nearestExpiry: string | null;
}

export async function compatibleStock(recipient: BloodGroup, executor: Knex | Knex.Transaction = db): Promise<AvailabilityRow[]> {
  const today = localToday();
  const groups = COMPATIBLE_DONORS[recipient];
  const counted: any[] = await executor('blood_units')
    .whereIn('blood_group', groups)
    .where('status', 'Available')
    .where('expiry_date', '>=', today)
    .groupBy('blood_group')
    .select('blood_group as code', db.raw('COUNT(*) as available'), db.raw('MIN(expiry_date) as nearest'));
  const rows = groups.map((code) => counted.find((r) => r.code === code) ?? { code, available: 0, nearest: null });
  return rows
    .map((r) => ({
      bloodGroup: r.code as BloodGroup,
      exactMatch: r.code === recipient,
      availableUnits: Number(r.available),
      nearestExpiry: (r.nearest as string | null) ?? null,
    }))
    .sort((a, b) => Number(b.exactMatch) - Number(a.exactMatch) || b.availableUnits - a.availableUnits || a.bloodGroup.localeCompare(b.bloodGroup));
}

export async function searchAvailability(bloodGroup: BloodGroup, units: number) {
  const groups = await compatibleStock(bloodGroup);
  const totalCompatible = groups.reduce((s, g) => s + g.availableUnits, 0);
  const exact = groups.find((g) => g.exactMatch)?.availableUnits ?? 0;
  const nearest = groups.map((g) => g.nearestExpiry).filter(Boolean).sort()[0] ?? null;
  return {
    bloodGroup,
    unitsWanted: units,
    exactUnits: exact,
    totalCompatibleUnits: totalCompatible,
    nearestExpiry: nearest,
    sufficient: totalCompatible >= units,
    groups,
  };
}
