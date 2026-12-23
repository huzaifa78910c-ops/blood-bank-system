/** Inventory and donation shapes returned by /api/inventory and /api/donations. */
import type { BloodGroup, UnitStatus } from '@bbms/shared';

export interface StockRow {
  bloodGroup: BloodGroup;
  availableUnits: number;
  availableVolumeMl: number;
  nearestExpiry: string | null;
  expiringSoon: number;
  minStockLevel: number;
  shortage: boolean;
}

export interface StockSummary {
  data: StockRow[];
  alertDays: number;
  today: string;
}

export interface BloodUnit {
  id: number;
  unitCode: string;
  bloodGroup: BloodGroup;
  collectionDate: string;
  expiryDate: string;
  volumeMl: number;
  status: UnitStatus;
  discardReason: string | null;
  donationId: number;
  donorCode: string;
  daysToExpiry: number;
}

export interface UnitDetail extends BloodUnit {
  history: { fromStatus: UnitStatus | null; toStatus: UnitStatus; reason: string | null; changedAt: string; changedBy: string }[];
}

export interface Donation {
  id: number;
  donationDate: string;
  volumeMl: number;
  screeningResult: 'Passed' | 'Failed';
  screeningNotes: string | null;
  donorId: number;
  donorCode: string;
  donorName: string;
  bloodGroup: BloodGroup;
  unitId: number;
  unitCode: string;
  unitStatus: UnitStatus;
  expiryDate: string;
  recordedBy: string;
  createdAt: string;
  campId: number | null;
  campName: string | null;
}
