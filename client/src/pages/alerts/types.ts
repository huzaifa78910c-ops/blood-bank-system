/** Donor alert shapes returned by /api/donor-alerts (FR-11). */
import type { BloodGroup } from '@bbms/shared';
import type { Donor } from '../donors/types';

export type AlertResponse = 'Pending' | 'Accepted' | 'Declined';
export type DeliveryStatus = 'Queued' | 'Sent' | 'Failed';

export interface Candidate extends Donor {
  exactMatch: boolean;
  alreadyAlerted: boolean;
}

export interface AlertRecipient {
  id: number;
  donorId: number;
  donorCode: string;
  donorName: string;
  bloodGroup: BloodGroup;
  contact: string;
  channel: 'Email' | 'SMS';
  deliveryStatus: DeliveryStatus;
  error: string | null;
  sentAt: string | null;
  response: AlertResponse;
  respondedAt: string | null;
}

export interface DonorAlert {
  id: number;
  message: string;
  bloodGroup: BloodGroup;
  requestId: number | null;
  requestCode: string | null;
  createdBy: string;
  createdAt: string;
  summary: { donors: number; sent: number; failed: number; accepted: number; declined: number };
  recipients: AlertRecipient[];
}

export interface DonorAlertRow {
  id: number;
  message: string;
  createdAt: string;
  bloodGroup: BloodGroup;
  requestCode: string | null;
  donors: number;
  accepted: number;
  failed: number;
}

export interface MyAlert {
  id: number;
  message: string;
  createdAt: string;
  bloodGroup: BloodGroup;
  response: AlertResponse;
  respondedAt: string | null;
}
