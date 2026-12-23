/**
 * Validation schemas shared by the API and the web app.
 * The server always validates with these (it is the authority, NFR-05);
 * the web app uses the same schemas to show inline errors before submitting.
 */
import { z } from 'zod';
import { BLOOD_GROUPS, CAMP_STATUSES, CONTACT_STATUSES, CONTACT_TOPICS, ELIGIBILITY_STATUSES, GENDERS, ROLES, REQUEST_STATUSES, SCREENING_RESULTS, SELF_REGISTER_ROLES, UNIT_STATUSES, URGENCY_LEVELS, type RoleCode } from './constants';
import { addDays, ageOn, localToday } from './eligibility';

const ALL_ROLES = Object.values(ROLES) as [RoleCode, ...RoleCode[]];
const SELF_ROLES = SELF_REGISTER_ROLES as unknown as [RoleCode, ...RoleCode[]];

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(50, 'Username must be at most 50 characters')
  .regex(/^[A-Za-z0-9_.]+$/, 'Use only letters, numbers, dots and underscores');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(191, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(120, 'Name must be at most 120 characters')
  .regex(/^[\p{L} .'-]+$/u, 'Name can contain letters, spaces, dots, apostrophes and hyphens');

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 -]{6,18}[0-9]$/, 'Enter a valid phone number, e.g. 03001234567 or +923001234567');

const idSchema = z.coerce.number().int().positive();

/** UC-01 self-registration (Donor, Patient / Attendant, Hospital Staff). */
export const registerSchema = z
  .object({
    roleCode: z.enum(SELF_ROLES, { error: 'Choose an account type' }),
    fullName: fullNameSchema,
    username: usernameSchema,
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    hospitalId: idSchema.optional(),
    designation: z.string().trim().max(80).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.roleCode === 'HOSPITAL_STAFF' && !v.hospitalId) {
      ctx.addIssue({ code: 'custom', path: ['hospitalId'], message: 'Choose your hospital' });
    }
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username or email').max(191),
  password: z.string().min(1, 'Enter your password').max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;


/** UC-09: System Administrator creates any kind of account. */
export const createUserSchema = z
  .object({
    roleCode: z.enum(ALL_ROLES, { error: 'Choose a role' }),
    fullName: fullNameSchema,
    username: usernameSchema,
    email: emailSchema,
    phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
    password: passwordSchema,
    hospitalId: idSchema.optional(),
    designation: z.string().trim().max(80).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.roleCode === 'HOSPITAL_STAFF' && !v.hospitalId) {
      ctx.addIssue({ code: 'custom', path: ['hospitalId'], message: 'Choose the hospital' });
    }
  });
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    roleCode: z.enum(ALL_ROLES).optional(),
    fullName: fullNameSchema.optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional().or(z.literal('').transform(() => null)).nullable(),
    hospitalId: idSchema.optional().nullable(),
    designation: z.string().trim().max(80).optional().nullable(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const resetPasswordSchema = z.object({ password: passwordSchema });

export const userListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  role: z.enum(ALL_ROLES).optional(),
  status: z.enum(['active', 'inactive', 'locked', 'deleted']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const hospitalSchema = z.object({
  name: z.string().trim().min(2, 'Enter the hospital name').max(150),
  city: z.string().trim().min(2, 'Enter the city').max(80),
  address: z.string().trim().max(255).optional().or(z.literal('').transform(() => undefined)),
  phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
  isActive: z.boolean().optional(),
});
export type HospitalInput = z.infer<typeof hospitalSchema>;

/** Allowed range for each configurable setting (System Admin, SRS 2.2). */
export const SETTING_RULES: Record<string, { label: string; min: number; max: number; unit: string }> = {
  min_donor_age: { label: 'Minimum donor age', min: 16, max: 30, unit: 'years' },
  max_donor_age: { label: 'Maximum donor age', min: 40, max: 75, unit: 'years' },
  min_donor_weight_kg: { label: 'Minimum donor weight', min: 40, max: 80, unit: 'kg' },
  min_donation_interval_days: { label: 'Days between whole-blood donations', min: 56, max: 365, unit: 'days' },
  unit_shelf_life_days: { label: 'Blood unit shelf life', min: 1, max: 49, unit: 'days' },
  expiry_alert_days: { label: 'Expiry alert window', min: 1, max: 30, unit: 'days' },
  session_idle_minutes: { label: 'Session idle timeout', min: 5, max: 120, unit: 'minutes' },
  max_failed_logins: { label: 'Failed logins before lock', min: 3, max: 10, unit: 'attempts' },
  lockout_minutes: { label: 'Account lock duration', min: 5, max: 120, unit: 'minutes' },
  min_volume_ml: { label: 'Minimum donation volume', min: 100, max: 450, unit: 'mL' },
  max_volume_ml: { label: 'Maximum donation volume', min: 250, max: 1000, unit: 'mL' },
  default_volume_ml: { label: 'Default donation volume', min: 100, max: 1000, unit: 'mL' },
  backup_enabled: { label: 'Automatic daily backup (1 = on, 0 = off)', min: 0, max: 1, unit: '' },
  backup_hour: { label: 'Automatic backup time (hour of day)', min: 0, max: 23, unit: 'h' },
  backup_keep_days: { label: 'Keep backups for', min: 1, max: 365, unit: 'days' },
};

export const updateSettingsSchema = z
  .record(z.string(), z.coerce.number().int())
  .superRefine((values, ctx) => {
    for (const [key, value] of Object.entries(values)) {
      const rule = SETTING_RULES[key];
      if (!rule) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'Unknown setting' });
      } else if (value < rule.min || value > rule.max) {
        ctx.addIssue({ code: 'custom', path: [key], message: `${rule.label} must be ${rule.min} to ${rule.max} ${rule.unit}` });
      }
    }
    const get = (k: string) => values[k];
    if (get('min_donor_age') !== undefined && get('max_donor_age') !== undefined && get('min_donor_age')! >= get('max_donor_age')!) {
      ctx.addIssue({ code: 'custom', path: ['max_donor_age'], message: 'Maximum age must be above minimum age' });
    }
    if (get('min_volume_ml') !== undefined && get('max_volume_ml') !== undefined && get('min_volume_ml')! >= get('max_volume_ml')!) {
      ctx.addIssue({ code: 'custom', path: ['max_volume_ml'], message: 'Maximum volume must be above minimum volume' });
    }
  });

export const auditQuerySchema = z.object({
  action: z.string().trim().max(64).optional(),
  entityType: z.string().trim().max(64).optional(),
  userId: z.coerce.number().int().positive().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

// ---------- Donors (FR-03, FR-04) ----------

const isoDateSchema = z.iso.date('Enter a valid date');

/** Youngest and oldest age accepted on a donor profile. Eligibility (18-60) is checked separately. */
export const DONOR_PROFILE_AGE = { min: 16, max: 100 } as const;

/**
 * FR-03 donor profile: name, age (as date of birth), gender, contact,
 * address, weight and blood group. lastDonationDate is optional and only
 * used when a donor gave blood before using this system (UC-02 2a).
 */
export const donorProfileSchema = z
  .object({
    fullName: fullNameSchema,
    phone: phoneSchema,
    gender: z.enum(GENDERS, { error: 'Choose a gender' }),
    dateOfBirth: isoDateSchema
      .refine((v) => v <= localToday(), 'Date of birth cannot be in the future')
      .refine((v) => {
        const age = ageOn(v, localToday());
        return v > localToday() || (age >= DONOR_PROFILE_AGE.min && age <= DONOR_PROFILE_AGE.max);
      }, `Age must be between ${DONOR_PROFILE_AGE.min} and ${DONOR_PROFILE_AGE.max} years`),
    weightKg: z.coerce
      .number({ error: 'Enter your weight in kg' })
      .min(30, 'Weight must be at least 30 kg')
      .max(250, 'Weight must be at most 250 kg')
      .transform((v) => Math.round(v * 10) / 10),
    bloodGroup: z.enum(BLOOD_GROUPS, { error: 'Choose a blood group' }),
    address: z.string().trim().min(5, 'Enter your address').max(255, 'Address is too long'),
    city: z.string().trim().min(2, 'Enter your city').max(80, 'City is too long'),
    lastDonationDate: isoDateSchema
      .refine((v) => v <= localToday(), 'Last donation date cannot be in the future')
      .optional()
      .nullable()
      .or(z.literal('').transform(() => null)),
  })
  .superRefine((v, ctx) => {
    if (v.lastDonationDate && v.lastDonationDate <= v.dateOfBirth) {
      ctx.addIssue({ code: 'custom', path: ['lastDonationDate'], message: 'Last donation date must be after the date of birth' });
    }
  });
export type DonorProfileInput = z.infer<typeof donorProfileSchema>;

/** UC-02 2a: staff confirm the last donation date, or that the donor never donated (null). */
export const confirmLastDonationSchema = z
  .object({ lastDonationDate: isoDateSchema.nullable() })
  .superRefine((v, ctx) => {
    if (v.lastDonationDate && v.lastDonationDate > localToday()) {
      ctx.addIssue({ code: 'custom', path: ['lastDonationDate'], message: 'Last donation date cannot be in the future' });
    }
  });

/** Blood Bank Administrator clears a failed-screening flag after review. */
export const clearScreeningFlagSchema = z.object({
  reason: z.string().trim().min(5, 'Explain why the flag is cleared (at least 5 characters)').max(255),
});

export const donorListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  city: z.string().trim().max(80).optional(),
  eligibility: z.enum(ELIGIBILITY_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type DonorListQuery = z.infer<typeof donorListQuerySchema>;

// ---------- Donations and inventory (FR-05, FR-06, FR-12) ----------

/** Blood bag / unit ID printed on the bag label: letters, digits and hyphens. */
export const unitCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(4, 'Unit ID must be at least 4 characters')
  .max(40, 'Unit ID must be at most 40 characters')
  .regex(/^[A-Z0-9-]+$/, 'Use only letters, numbers and hyphens');

/**
 * UC-03 record donation and screening. Volume limits come from settings and
 * are checked again by the server; the range here is the absolute bound.
 */
export const recordDonationSchema = z
  .object({
    donorId: idSchema,
    bloodGroup: z.enum(BLOOD_GROUPS, { error: 'Confirm the blood group' }),
    donationDate: isoDateSchema.refine((v) => v <= localToday(), 'Donation date cannot be in the future'),
    volumeMl: z.coerce.number({ error: 'Enter the volume in mL' }).int('Volume must be a whole number').min(100).max(1000),
    unitCode: unitCodeSchema,
    screeningResult: z.enum(SCREENING_RESULTS, { error: 'Choose the screening result' }),
    screeningNotes: z.string().trim().max(500).optional().or(z.literal('').transform(() => undefined)),
    /** FR-16: optional donation camp where the blood was collected. */
    campId: idSchema.optional().or(z.literal('').transform(() => undefined)),
  })
  .superRefine((v, ctx) => {
    if (v.screeningResult === 'Failed' && (!v.screeningNotes || v.screeningNotes.length < 3)) {
      ctx.addIssue({ code: 'custom', path: ['screeningNotes'], message: 'Describe why screening failed' });
    }
  });
export type RecordDonationInput = z.infer<typeof recordDonationSchema>;

export const donationListQuerySchema = z.object({
  donorId: z.coerce.number().int().positive().optional(),
  screeningResult: z.enum(SCREENING_RESULTS).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const unitListQuerySchema = z.object({
  status: z.enum(UNIT_STATUSES).optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  expiringWithinDays: z.coerce.number().int().min(0).max(60).optional(),
  search: z.string().trim().max(40).optional(),
  collectedFrom: z.iso.date().optional(),
  collectedTo: z.iso.date().optional(),
  expiresFrom: z.iso.date().optional(),
  expiresTo: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** UC-04 5a: discard a damaged unit with a reason. */
export const discardUnitSchema = z.object({
  reason: z.string().trim().min(5, 'Give a reason (at least 5 characters)').max(255),
});

/** Blood Bank Administrator sets the minimum stock per group (shortage threshold). */
export const minStockLevelsSchema = z
  .record(z.string(), z.coerce.number().int().min(0, 'Must be 0 or more').max(1000, 'Must be 1000 or less'))
  .superRefine((v, ctx) => {
    for (const key of Object.keys(v)) {
      if (!(BLOOD_GROUPS as readonly string[]).includes(key)) ctx.addIssue({ code: 'custom', path: [key], message: 'Unknown blood group' });
    }
  });

// ---------- Blood requests and issue (FR-07 to FR-10) ----------

/** Longest time ahead a request can be dated (a request is for a near-term need). */
export const MAX_REQUEST_DAYS_AHEAD = 90;
export const MAX_UNITS_PER_REQUEST = 20;

/** FR-07 / UC-05: patient name, hospital, blood group, units, urgency, required date. */
export const createRequestSchema = z.object({
  patientName: fullNameSchema,
  hospitalId: idSchema,
  bloodGroup: z.enum(BLOOD_GROUPS, { error: 'Choose a blood group' }),
  unitsRequested: z.coerce
    .number({ error: 'Enter the number of units' })
    .int('Units must be a whole number')
    .min(1, 'At least 1 unit')
    .max(MAX_UNITS_PER_REQUEST, `At most ${MAX_UNITS_PER_REQUEST} units per request`),
  urgency: z.enum(URGENCY_LEVELS, { error: 'Choose the urgency' }),
  requiredDate: isoDateSchema
    .refine((v) => v >= localToday(), 'Required date cannot be in the past')
    .refine((v) => v <= addDays(localToday(), MAX_REQUEST_DAYS_AHEAD), `Required date must be within ${MAX_REQUEST_DAYS_AHEAD} days`),
  notes: z.string().trim().max(500).optional().or(z.literal('').transform(() => undefined)),
});
export type CreateRequestInput = z.infer<typeof createRequestSchema>;

export const requestListQuerySchema = z.object({
  status: z.enum(REQUEST_STATUSES).optional(),
  urgency: z.enum(URGENCY_LEVELS).optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  search: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const rejectRequestSchema = z.object({
  reason: z.string().trim().min(5, 'Give a reason (at least 5 characters)').max(255),
});

/** UC-06 step 4: issue units to a recipient. Fewer than the remaining units is a partial issue (3a). */
export const issueRequestSchema = z.object({
  units: z.coerce.number().int('Units must be a whole number').min(1, 'At least 1 unit').max(MAX_UNITS_PER_REQUEST),
  recipientName: fullNameSchema,
});

/** FR-10 / UC-07 search availability. */
export const availabilityQuerySchema = z.object({
  bloodGroup: z.enum(BLOOD_GROUPS, { error: 'Choose a blood group' }),
  units: z.coerce.number().int().min(1).max(100).default(1),
});

// ---------- Milestone 5: donor alerts, filters, reports (FR-11, FR-14, FR-15) ----------

export const ALERT_CHANNEL_VALUES = ['Email', 'SMS'] as const;

/** UC-07 step 3/4: eligible donors whose group can give to the patient's group. */
export const alertCandidatesQuerySchema = z.object({
  bloodGroup: z.enum(BLOOD_GROUPS, { error: 'Choose a blood group' }),
  city: z.string().trim().max(80).optional(),
  requestId: z.coerce.number().int().positive().optional(),
});

/** UC-07 step 5: notify the selected donors. */
export const sendDonorAlertSchema = z.object({
  bloodGroup: z.enum(BLOOD_GROUPS, { error: 'Choose a blood group' }),
  requestId: z.coerce.number().int().positive().optional(),
  donorIds: z.array(z.coerce.number().int().positive()).min(1, 'Select at least one donor').max(200, 'At most 200 donors at once'),
  channels: z.array(z.enum(ALERT_CHANNEL_VALUES)).min(1, 'Choose email, SMS or both'),
  message: z.string().trim().min(10, 'Write a short message (at least 10 characters)').max(500),
});
export type SendDonorAlertInput = z.infer<typeof sendDonorAlertSchema>;

export const alertResponseSchema = z.object({ response: z.enum(['Accepted', 'Declined'], { error: 'Choose accept or decline' }) });
export const alertTokenResponseSchema = alertResponseSchema.extend({ token: z.string().trim().min(20).max(200) });

/** FR-15 / UC-08: report type and date range. */
export const REPORT_TYPES = ['stock', 'donations', 'requests', 'wastage', 'shortage'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_LABELS: Record<ReportType, string> = {
  stock: 'Stock report',
  donations: 'Donation report',
  requests: 'Request report',
  wastage: 'Expiry and wastage report',
  shortage: 'Shortage report',
};
export const reportQuerySchema = z
  .object({ from: z.iso.date('Choose a start date'), to: z.iso.date('Choose an end date') })
  .refine((v) => v.from <= v.to, { path: ['to'], message: 'End date must be on or after the start date' })
  .refine((v) => v.to <= localToday(), { path: ['to'], message: 'End date cannot be in the future' })
  .refine((v) => v.from >= addDays(v.to, -366), { path: ['from'], message: 'Choose a range of at most one year' });


// ---------- Milestone 6: donation camps (FR-16) ----------

/** Farthest ahead a camp can be planned. */
export const MAX_CAMP_DAYS_AHEAD = 365;

/** FR-16: date, location and target blood groups of a donation camp. */
export const campSchema = z.object({
  name: z.string().trim().min(3, 'Enter a camp name (at least 3 characters)').max(150),
  campDate: isoDateSchema
    .refine((v) => v >= localToday(), 'Camp date cannot be in the past')
    .refine((v) => v <= addDays(localToday(), MAX_CAMP_DAYS_AHEAD), `Plan at most ${MAX_CAMP_DAYS_AHEAD} days ahead`),
  location: z.string().trim().min(3, 'Enter the venue or address').max(255),
  city: z.string().trim().min(2, 'Enter the city').max(80),
  targetGroups: z.array(z.enum(BLOOD_GROUPS)).min(1, 'Choose at least one target blood group').max(8),
  notes: z.string().trim().max(1000).optional().or(z.literal('').transform(() => undefined)),
});
export type CampInput = z.infer<typeof campSchema>;

export const campStatusSchema = z.object({
  status: z.enum(['Completed', 'Cancelled'], { error: 'Choose Completed or Cancelled' }),
  note: z.string().trim().max(255).optional().or(z.literal('').transform(() => undefined)),
});

export const campListQuerySchema = z.object({
  status: z.enum(CAMP_STATUSES).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// ---------- AI assistant (chat widget) ----------

/** One message of the chat widget conversation. The browser keeps the history and sends the last few turns. */
export const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});

export const chatRequestSchema = z.object({
  messages: z
    .array(chatMessageSchema)
    .min(1, 'Type a question')
    .max(20)
    .refine((m) => m.length === 0 || m[m.length - 1]!.role === 'user', 'The last message must be a question'),
  /** Page the visitor is on (helps answer "how do I do this here?"). */
  page: z.string().trim().max(200).optional(),
});
export type ChatRequestInput = z.infer<typeof chatRequestSchema>;

/** Organisation details on the public website (System Administrator). */
const siteText = (label: string, max: number) =>
  z.string().trim().min(1, `Enter the ${label}`).max(max, `${label[0]!.toUpperCase()}${label.slice(1)} is too long (max ${max})`);
export const siteInfoSchema = z.object({
  orgName: siteText('organisation name', 80),
  tagline: siteText('tagline', 140),
  phone: siteText('phone number', 30),
  emergencyPhone: siteText('emergency number', 30),
  email: emailSchema,
  address: siteText('address', 200),
  hours: siteText('opening hours', 160),
});
export type SiteInfoInput = z.infer<typeof siteInfoSchema>;

/** Public contact form. */
export const contactMessageSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(120, 'Name is too long'),
  email: emailSchema,
  phone: z
    .string()
    .trim()
    .max(30, 'Phone number is too long')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  topic: z.enum(CONTACT_TOPICS, { message: 'Choose a topic' }),
  message: z.string().trim().min(10, 'Write at least 10 characters').max(2000, 'Message is too long (max 2000 characters)'),
});
export type ContactMessageInput = z.infer<typeof contactMessageSchema>;

export const contactStatusSchema = z.object({ status: z.enum(CONTACT_STATUSES) });

export const contactListQuerySchema = z.object({
  status: z.enum(CONTACT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
