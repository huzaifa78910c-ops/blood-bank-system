/**
 * Shared constants used by both the API (server) and the web app (client).
 * Keeping them in one place guarantees that both sides apply the same
 * blood group values, role codes and status names defined in the SRS.
 */

/** The 8 ABO/Rh blood groups listed in SRS section 1.5. */
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

/**
 * Red-cell compatibility: for each recipient group, the donor groups it can
 * safely receive. O- is the universal donor, AB+ the universal recipient
 * (SRS section 1.5). Used by the server (stock, issue, donor matching) and for
 * client-side display.
 */
export const COMPATIBLE_DONORS: Record<BloodGroup, readonly BloodGroup[]> = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
};

/** The 6 user roles of SRS section 2.2 / FR-02. */
export const ROLES = {
  SYS_ADMIN: 'SYS_ADMIN',
  BB_ADMIN: 'BB_ADMIN',
  BB_STAFF: 'BB_STAFF',
  HOSPITAL_STAFF: 'HOSPITAL_STAFF',
  PATIENT: 'PATIENT',
  DONOR: 'DONOR',
} as const;
export type RoleCode = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LABELS: Record<RoleCode, string> = {
  SYS_ADMIN: 'System Administrator',
  BB_ADMIN: 'Blood Bank Administrator',
  BB_STAFF: 'Blood Bank Staff',
  HOSPITAL_STAFF: 'Hospital Staff',
  PATIENT: 'Patient / Attendant',
  DONOR: 'Blood Donor',
};

/** Roles that may create their own account (UC-01). */
export const SELF_REGISTER_ROLES: readonly RoleCode[] = ['DONOR', 'PATIENT', 'HOSPITAL_STAFF'];

export const GENDERS = ['Male', 'Female', 'Other'] as const;
export type Gender = (typeof GENDERS)[number];

/** FR-07 urgency levels, in priority order (highest first). */
export const URGENCY_LEVELS = ['Critical', 'Urgent', 'Normal'] as const;
export type Urgency = (typeof URGENCY_LEVELS)[number];

/** FR-08 request statuses. */
export const REQUEST_STATUSES = ['Pending', 'Approved', 'Fulfilled', 'Rejected'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** Blood unit lifecycle (FR-06, FR-12, UC-03, UC-04). */
export const UNIT_STATUSES = ['Available', 'Issued', 'Expired', 'Discarded'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const SCREENING_RESULTS = ['Passed', 'Failed'] as const;
export type ScreeningResult = (typeof SCREENING_RESULTS)[number];

export const ELIGIBILITY_STATUSES = ['Eligible', 'Not Eligible', 'Unknown'] as const;
export type EligibilityStatus = (typeof ELIGIBILITY_STATUSES)[number];

export const CAMP_STATUSES = ['Planned', 'Completed', 'Cancelled'] as const;
export const ALERT_CHANNELS = ['Email', 'SMS'] as const;
export const DELIVERY_STATUSES = ['Queued', 'Sent', 'Failed'] as const;
export const ALERT_RESPONSES = ['Pending', 'Accepted', 'Declined'] as const;

/**
 * Default values for configurable settings (stored in the settings table).
 * Values marked "SRS" come straight from the SRS; the others are the
 * documented defaults for gaps in the SRS (see proposal, last section).
 */
export const DEFAULT_SETTINGS = {
  min_donor_age: '18', // SRS FR-04
  max_donor_age: '60', // SRS FR-04
  min_donor_weight_kg: '50', // SRS FR-04
  min_donation_interval_days: '90', // SRS FR-04
  expiry_alert_days: '7', // SRS FR-12
  session_idle_minutes: '30', // SRS FR-01
  max_failed_logins: '5', // SRS FR-01
  lockout_minutes: '15', // SRS FR-01
  unit_shelf_life_days: '35', // gap 1: whole blood shelf life
  min_volume_ml: '250', // gap 8
  max_volume_ml: '500', // gap 8
  default_volume_ml: '450', // gap 8
  backup_enabled: '1', // NFR-06: automatic daily backup on (1) or off (0)
  backup_hour: '2', // NFR-06: hour of the day (0-23, server PC time) for the automatic backup
  backup_keep_days: '14', // NFR-06: delete backups older than this (the newest 3 are always kept)
} as const;
export type SettingKey = keyof typeof DEFAULT_SETTINGS;

/** Shape of the signed-in user returned by GET /api/auth/me. */
export interface SessionUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: RoleCode;
  roleLabel: string;
  hospitalId: number | null;
}

/**
 * Organisation details shown on the public website (header, footer, Contact
 * and About pages). Stored in the settings table under these keys and edited by
 * the System Administrator on Settings, so nothing on the site is hard-coded.
 */
export const DEFAULT_SITE_INFO = {
  site_org_name: 'LifeLine Blood Bank',
  site_tagline: 'Every drop tracked, every request answered.',
  site_phone: '0300-0000000',
  site_emergency_phone: '1122',
  site_email: 'info@lifeline-bloodbank.local',
  site_address: 'Main Boulevard, Lahore',
  site_hours: 'Mon to Sat, 9:00 AM to 5:00 PM. Emergency issue 24/7.',
} as const;
export type SiteInfoKey = keyof typeof DEFAULT_SITE_INFO;

/** Public site details as the API returns them. */
export interface SiteInfo {
  orgName: string;
  tagline: string;
  phone: string;
  emergencyPhone: string;
  email: string;
  address: string;
  hours: string;
  rules: { minAge: number; maxAge: number; minWeightKg: number; intervalDays: number };
}

export const CONTACT_STATUSES = ['New', 'Read', 'Closed'] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];
export const CONTACT_TOPICS = ['General question', 'Becoming a donor', 'Blood request', 'Hospital partnership', 'Donation camp', 'Feedback'] as const;
