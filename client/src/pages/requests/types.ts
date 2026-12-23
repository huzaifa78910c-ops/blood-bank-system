/** Shapes returned by /api/requests and /api/availability (FR-07 to FR-10). */
import type { BloodGroup, RequestStatus, Urgency } from '@bbms/shared';

export interface BloodRequest {
  id: number;
  requestCode: string;
  requesterId: number;
  requesterName: string;
  requesterRole: string;
  patientName: string;
  hospitalId: number;
  hospitalName: string;
  bloodGroup: BloodGroup;
  unitsRequested: number;
  unitsIssued: number;
  urgency: Urgency;
  requiredDate: string;
  status: RequestStatus;
  rejectionReason: string | null;
  notes: string | null;
  shortageFlagged: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IssuedUnit {
  id: number;
  unitCode: string;
  bloodGroup: BloodGroup;
  expiryDate: string;
  volumeMl: number;
}

export interface RequestDetail extends BloodRequest {
  timeline: { fromStatus: RequestStatus | null; toStatus: RequestStatus; note: string | null; changedAt: string; changedBy: string }[];
  issues: { id: number; issuedAt: string; recipientName: string; issuedBy: string; units: IssuedUnit[] }[];
}

export interface Availability {
  bloodGroup: BloodGroup;
  unitsWanted: number;
  exactUnits: number;
  totalCompatibleUnits: number;
  nearestExpiry: string | null;
  sufficient: boolean;
  groups: { bloodGroup: BloodGroup; exactMatch: boolean; availableUnits: number; nearestExpiry: string | null }[];
}
