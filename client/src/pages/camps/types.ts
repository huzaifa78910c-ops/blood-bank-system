/** Donation camp shapes returned by /api/camps (FR-16). */
import type { BloodGroup } from '@bbms/shared';

export type CampStatus = 'Planned' | 'Completed' | 'Cancelled';

export interface Camp {
  id: number;
  name: string;
  campDate: string;
  location: string;
  city: string;
  status: CampStatus;
  notes: string | null;
  targetGroups: BloodGroup[];
  donationCount: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CampDetail extends Camp {
  outcome: { donations: number; unitsCollected: number; volumeMl: number };
  groups: { bloodGroup: BloodGroup; target: boolean; donorsInCity: number; eligibleInCity: number; donations: number; unitsCollected: number; volumeMl: number }[];
  donations: { id: number; donorCode: string; donorName: string; bloodGroup: BloodGroup; volumeMl: number; screeningResult: 'Passed' | 'Failed'; unitCode: string | null }[];
}

export interface CampSuggestions {
  from: string;
  to: string;
  groups: { bloodGroup: BloodGroup; available: number; minStock: number; unitsOwed: number; unitsToCollect: number }[];
  cities: { city: string; eligibleDonors: number }[];
}
