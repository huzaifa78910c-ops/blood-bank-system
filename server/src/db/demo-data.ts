/**
 * Demo data: `npm run db:demo`.
 *
 * Fills every table of the app with realistic sample records so each page,
 * dashboard, report and PDF has something to show. It is NOT run by
 * `db:seed` and the app never depends on it: it only adds rows to MySQL.
 *
 * How the data stays consistent with the app's own rules:
 *   - Dates are relative to today, so the data looks current whenever it is loaded.
 *   - Every donation is checked with the same eligibility engine the API uses
 *     (age, weight, 90-day interval, failed-screening flag) on its donation date.
 *   - Unit expiry = donation date + the shelf life setting; failed screening
 *     makes the unit Discarded and flags the donor, exactly as recordDonation does.
 *   - Requests are replayed in date order: units are issued only if they were
 *     Available, compatible and unexpired on the issue day, earliest expiry first.
 *   - Units past their expiry date are expired the way the hourly expiry job does it.
 *   - The notifications and audit log entries the API would have written are
 *     written too, with matching dates (the audit log also holds each unit's and
 *     request's status history, and donor alerts are notification rows).
 *
 * Safe to run more than once: if the demo accounts already exist it stops
 * and changes nothing. Everything runs in one transaction, so a failure
 * leaves the database as it was.
 */
import type { Knex } from 'knex';
import { createHash, randomBytes } from 'node:crypto';
import {
  COMPATIBLE_DONORS,
  addDays,
  addYears,
  evaluateEligibility,
  localToday,
  type BloodGroup,
  type EligibilityRules,
} from '@bbms/shared';
import { hashPassword } from '../lib/password.js';
import { TABLES } from './schema.js';

/** Password of every demo account. */
export const DEMO_PASSWORD = 'Demo@12345';
/** The demo Blood Bank Administrator; its presence means demo data is loaded. */
const MARKER_USERNAME = 'bb.admin';
const DEMO_IP = '127.0.0.1';
const DEMO_AGENT = 'Demo data loader';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Deterministic random numbers, so every run produces the same data set. */
function makeRandom(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    chance: (p: number) => next() < p,
  };
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

async function inChunks<T>(rows: T[], size: number, fn: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

// ---------------------------------------------------------------------------
// Fixed reference lists (fictional people and places)
// ---------------------------------------------------------------------------

const MALE_NAMES = ['Ali', 'Ahmed', 'Bilal', 'Hamza', 'Usman', 'Hassan', 'Zain', 'Saad', 'Fahad', 'Omer', 'Talha', 'Imran', 'Kashif', 'Waqas', 'Junaid', 'Adeel', 'Shahzad', 'Arslan', 'Danish', 'Rizwan', 'Nabeel', 'Haris', 'Salman', 'Faizan', 'Asim', 'Tariq', 'Naveed', 'Sohail', 'Yasir', 'Kamran'];
const FEMALE_NAMES = ['Ayesha', 'Fatima', 'Sana', 'Hira', 'Maryam', 'Zainab', 'Amna', 'Iqra', 'Sadia', 'Rabia', 'Mahnoor', 'Kiran', 'Nimra', 'Areeba', 'Saba', 'Hina', 'Javeria', 'Mehwish', 'Laiba', 'Anum'];
const SURNAMES = ['Khan', 'Ahmed', 'Raza', 'Malik', 'Butt', 'Qureshi', 'Sheikh', 'Chaudhry', 'Hussain', 'Siddiqui', 'Mirza', 'Javed', 'Iqbal', 'Aslam', 'Rehman', 'Shah', 'Abbasi', 'Rana', 'Bhatti', 'Akhtar', 'Nawaz', 'Anwar', 'Saleem', 'Farooq', 'Hashmi'];
const CITIES = ['Lahore', 'Lahore', 'Lahore', 'Lahore', 'Rawalpindi', 'Islamabad', 'Faisalabad', 'Gujranwala', 'Multan', 'Sialkot'];
const AREAS: Record<string, string[]> = {
  Lahore: ['Model Town', 'Johar Town', 'Gulberg III', 'DHA Phase 5', 'Iqbal Town', 'Wapda Town', 'Samanabad', 'Garden Town', 'Faisal Town', 'Township'],
  Rawalpindi: ['Satellite Town', 'Saddar', 'Bahria Town Phase 4', 'Chaklala Scheme 3'],
  Islamabad: ['G-11/2', 'F-10/3', 'I-8/4', 'E-11/1'],
  Faisalabad: ['Peoples Colony', 'Madina Town', 'Gulberg'],
  Gujranwala: ['Satellite Town', 'Model Town', 'Peoples Colony'],
  Multan: ['Gulgasht Colony', 'Shah Rukn-e-Alam Colony', 'Cantt'],
  Sialkot: ['Cantt', 'Model Town', 'Ugoki Road'],
};

/** 80 donors, roughly the blood group mix seen in Pakistan. */
const GROUP_PLAN: [BloodGroup, number][] = [
  ['O+', 22], ['B+', 21], ['A+', 16], ['AB+', 7], ['O-', 4], ['B-', 4], ['A-', 3], ['AB-', 3],
];

const HOSPITALS = [
  { name: 'Green Crescent General Hospital', city: 'Lahore', address: '12 Jail Road, Lahore', phone: '042-35710001', active: true },
  { name: 'City Care Teaching Hospital', city: 'Lahore', address: '45 Ferozepur Road, Lahore', phone: '042-35920045', active: true },
  { name: 'Ravi Women & Children Hospital', city: 'Lahore', address: '8 Shadman Market, Lahore', phone: '042-37580008', active: true },
  { name: 'Margalla Medical Centre', city: 'Islamabad', address: 'Plot 3, G-8 Markaz, Islamabad', phone: '051-2250003', active: true },
  { name: 'Potohar District Hospital', city: 'Rawalpindi', address: 'Murree Road, Rawalpindi', phone: '051-5550017', active: true },
  { name: 'Chenab Heart & Kidney Institute', city: 'Faisalabad', address: 'Canal Road, Faisalabad', phone: '041-8720044', active: true },
  { name: 'Sutlej Valley Surgical Clinic', city: 'Multan', address: 'Bosan Road, Multan', phone: '061-6510009', active: false },
];

const FAIL_NOTES = [
  'Hepatitis B surface antigen (HBsAg) reactive.',
  'Anti-HCV antibody reactive on screening.',
  'Malaria parasite seen on blood film.',
  'Syphilis (TPHA) reactive.',
];

// ---------------------------------------------------------------------------
// Types used while the timeline is built
// ---------------------------------------------------------------------------

interface DemoUser {
  id: number;
  username: string;
  fullName: string;
  role: string;
  hospitalId?: number;
  createdOn: string;
}

interface DonorSim {
  id: number;
  userId: number;
  code: string;
  fullName: string;
  gender: 'Male' | 'Female';
  dob: string;
  weight: number;
  group: BloodGroup;
  city: string;
  phone: string;
  email: string;
  createdOn: string;
  active: boolean;
  donations: string[]; // dates actually recorded, ascending
  flaggedOn: string | null;
  clearedOn: string | null;
  selfDeclaredLast: string | null;
}

interface UnitSim {
  id: number;
  code: string;
  group: BloodGroup;
  collected: string;
  expiry: string;
  status: 'Available' | 'Issued' | 'Expired' | 'Discarded';
}

interface AuditRow {
  user_id: number | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_values: string | null;
  new_values: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: Date;
}

interface NotificationRow {
  user_id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: Date | null;
  created_at: Date;
  // Donor alert fields (type DONOR_ALERT only)
  alert_id?: number | null;
  request_id?: number | null;
  blood_group?: string | null;
  sent_by?: number | null;
  email_status?: string | null;
  sms_status?: string | null;
  delivery_error?: string | null;
  delivered_at?: Date | null;
  response?: string | null;
  responded_at?: Date | null;
  response_token_hash?: string | null;
}

/** Stands for an alert number until the alert's notification rows are saved and get ids. */
const alertPlaceholder = (n: number) => `@alert${n}@`;

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export interface DemoSummary {
  skipped: boolean;
  counts: Record<string, number>;
}

export async function seedDemoData(knex: Knex): Promise<DemoSummary> {
  const exists = await knex('users').where({ username: MARKER_USERNAME }).first('id');
  if (exists) return { skipped: true, counts: {} };

  const passwordHash = await hashPassword(DEMO_PASSWORD);

  await knex.transaction(async (trx) => {
    await buildDemoData(trx, passwordHash);
  });

  const counts: Record<string, number> = {};
  for (const t of TABLES) {
    const [{ n }] = await knex(t).count({ n: '*' });
    counts[t] = Number(n);
  }
  return { skipped: false, counts };
}

/** Builds the whole data set inside the caller's transaction (exported for tests). */
export async function buildDemoData(trx: Knex.Transaction, passwordHash: string) {
  const rnd = makeRandom(20261216);
  const today = localToday();
  const now = new Date();
  const day = (offset: number) => addDays(today, offset);
  /** A local date and time as a timestamp, never later than "now". */
  const at = (date: string, hour = 10, minute = 0): Date => {
    const d = new Date(`${date}T${pad(hour)}:${pad(minute)}:00`);
    return d > now ? new Date(now.getTime() - 60_000) : d;
  };
  const plusMinutes = (d: Date, m: number) => {
    const r = new Date(d.getTime() + m * 60_000);
    return r > now ? new Date(now.getTime() - 30_000) : r;
  };

  const audits: AuditRow[] = [];
  const audit = (when: Date, userId: number | null, action: string, entityType: string, entityId: string | number | null, newValues?: object | null, oldValues?: object | null) => {
    audits.push({
      user_id: userId,
      action,
      entity_type: entityType,
      entity_id: entityId != null ? String(entityId) : null,
      old_values: oldValues ? JSON.stringify(oldValues) : null,
      new_values: newValues ? JSON.stringify(newValues) : null,
      ip_address: DEMO_IP,
      user_agent: userId === null && action === 'UNIT_EXPIRED' ? null : DEMO_AGENT,
      created_at: when,
    });
  };
  const notifications: NotificationRow[] = [];
  /** When each demo account was created; nobody is notified before their account exists. */
  const userCreated = new Map<number, Date>();
  const notify = (userIds: number[], when: Date, n: { type: string; title: string; body?: string; link?: string }) => {
    // Older than three days: treat as read, the way a working team would have.
    const ageDays = (now.getTime() - when.getTime()) / 86_400_000;
    for (const user_id of new Set(userIds)) {
      const since = userCreated.get(user_id);
      if (since && since > when) continue;
      notifications.push({
        user_id,
        type: n.type,
        title: n.title.slice(0, 150),
        body: n.body?.slice(0, 500) ?? null,
        link: n.link ?? null,
        read_at: ageDays > 3 ? plusMinutes(when, 90 + (user_id % 7) * 40) : null,
        created_at: when,
      });
    }
  };

  // ----- Reference data that db:seed created -----
  const compatibleDonorGroups = (recipient: BloodGroup): BloodGroup[] => [...COMPATIBLE_DONORS[recipient]];

  const settings: Record<string, string> = Object.fromEntries(
    (await trx('settings').select('setting_key', 'value')).map((r: { setting_key: string; value: string }) => [r.setting_key, r.value]),
  );
  const num = (key: string, fallback: number) => (settings[key] !== undefined ? Number(settings[key]) : fallback);
  const rules: EligibilityRules = {
    minAge: num('min_donor_age', 18),
    maxAge: num('max_donor_age', 60),
    minWeightKg: num('min_donor_weight_kg', 50),
    minIntervalDays: num('min_donation_interval_days', 90),
  };
  const shelfLife = num('unit_shelf_life_days', 35);
  const minVolume = num('min_volume_ml', 250);
  const maxVolume = num('max_volume_ml', 500);
  const volumeOf = () => Math.min(maxVolume, Math.max(minVolume, rnd.pick([450, 450, 450, 450, 400, 350])));

  const sysAdmin = await trx('users').where('role', 'SYS_ADMIN').orderBy('id').first('id');
  if (!sysAdmin) throw new Error('Run `npm run db:seed` first (no System Administrator).');
  const sysAdminId: number = sysAdmin.id;

  // ----- Hospitals -----
  const hospitalIds: number[] = [];
  for (const h of HOSPITALS) {
    const found = await trx('hospitals').where({ name: h.name }).first('id');
    if (found) hospitalIds.push(found.id);
    else {
      const [id] = await trx('hospitals').insert({ name: h.name, city: h.city, address: h.address, phone: h.phone, is_active: h.active, created_at: at(day(-400), 11), updated_at: at(day(-400), 11) });
      hospitalIds.push(id!);
      audit(at(day(-400), 11), sysAdminId, 'HOSPITAL_CREATED', 'hospital', id!, { name: h.name, city: h.city });
    }
  }
  const activeHospitalIds = hospitalIds.filter((_, i) => HOSPITALS[i]!.active);

  // ----- Users -----
  const usedEmails = new Set<string>((await trx('users').select('email')).map((r: { email: string }) => r.email.toLowerCase()));
  const usedUsernames = new Set<string>((await trx('users').select('username')).map((r: { username: string }) => r.username.toLowerCase()));
  let phoneSeq = 1000;
  const newPhone = () => `03${rnd.pick(['00', '01', '05', '11', '21', '33', '45'])}${pad(4000000 + phoneSeq++ * 37, 7)}`;

  async function createUser(opts: {
    username: string;
    fullName: string;
    role: string;
    createdOn: string;
    selfRegistered: boolean;
    active?: boolean;
    hospitalId?: number;
    designation?: string;
  }): Promise<DemoUser> {
    let username = opts.username.toLowerCase();
    for (let i = 2; usedUsernames.has(username); i++) username = `${opts.username.toLowerCase()}${i}`;
    usedUsernames.add(username);
    let email = `${username}@example.com`;
    for (let i = 2; usedEmails.has(email); i++) email = `${username}${i}@example.com`;
    usedEmails.add(email);
    const created = at(opts.createdOn, rnd.int(9, 19), rnd.int(0, 59));
    const [id] = await trx('users').insert({
      role: opts.role,
      username,
      email,
      password_hash: passwordHash,
      full_name: opts.fullName,
      phone: newPhone(),
      is_active: opts.active ?? true,
      hospital_id: opts.hospitalId ?? null,
      designation: opts.hospitalId ? (opts.designation ?? null) : null,
      created_at: created,
      updated_at: created,
    });
    if (opts.selfRegistered) {
      audit(created, id!, 'USER_REGISTERED', 'user', id!, { username, email, role: opts.role });
      audit(plusMinutes(created, 1), id!, 'LOGIN', 'user', id!, { after: 'registration' });
    } else {
      audit(created, sysAdminId, 'USER_CREATED', 'user', id!, { username, email, role: opts.role, fullName: opts.fullName });
    }
    userCreated.set(id!, created);
    return { id: id!, username, fullName: opts.fullName, role: opts.role, hospitalId: opts.hospitalId, createdOn: opts.createdOn };
  }

  const bbAdmin = await createUser({ username: MARKER_USERNAME, fullName: 'Dr. Ayesha Siddiqui', role: 'BB_ADMIN', createdOn: day(-420), selfRegistered: false });
  const staff = [
    await createUser({ username: 'staff.bilal', fullName: 'Bilal Ahmed', role: 'BB_STAFF', createdOn: day(-418), selfRegistered: false }),
    await createUser({ username: 'staff.sana', fullName: 'Sana Javed', role: 'BB_STAFF', createdOn: day(-410), selfRegistered: false }),
    await createUser({ username: 'staff.usman', fullName: 'Usman Tariq', role: 'BB_STAFF', createdOn: day(-240), selfRegistered: false }),
  ];
  const hospitalStaff = [
    await createUser({ username: 'hs.greencrescent', fullName: 'Dr. Farah Naz', role: 'HOSPITAL_STAFF', createdOn: day(-395), selfRegistered: true, hospitalId: hospitalIds[0], designation: 'Transfusion Officer' }),
    await createUser({ username: 'hs.citycare', fullName: 'Imran Shah', role: 'HOSPITAL_STAFF', createdOn: day(-380), selfRegistered: true, hospitalId: hospitalIds[1], designation: 'Head Nurse, Surgical Ward' }),
    await createUser({ username: 'hs.ravi', fullName: 'Dr. Hina Rauf', role: 'HOSPITAL_STAFF', createdOn: day(-300), selfRegistered: true, hospitalId: hospitalIds[2], designation: 'Medical Officer, Labour Room' }),
    await createUser({ username: 'hs.margalla', fullName: 'Asad Mehmood', role: 'HOSPITAL_STAFF', createdOn: day(-260), selfRegistered: false, hospitalId: hospitalIds[3], designation: 'Laboratory Manager' }),
    await createUser({ username: 'hs.potohar', fullName: 'Dr. Kamran Abbasi', role: 'HOSPITAL_STAFF', createdOn: day(-200), selfRegistered: true, hospitalId: hospitalIds[4], designation: 'Emergency Physician' }),
  ];
  const patients = [
    await createUser({ username: 'patient.zainab', fullName: 'Zainab Akhtar', role: 'PATIENT', createdOn: day(-350), selfRegistered: true }),
    await createUser({ username: 'patient.hamza', fullName: 'Hamza Rehman', role: 'PATIENT', createdOn: day(-290), selfRegistered: true }),
    await createUser({ username: 'patient.maryam', fullName: 'Maryam Iqbal', role: 'PATIENT', createdOn: day(-180), selfRegistered: true }),
    await createUser({ username: 'patient.faisal', fullName: 'Faisal Qureshi', role: 'PATIENT', createdOn: day(-95), selfRegistered: true }),
    await createUser({ username: 'patient.noor', fullName: 'Noor Fatima', role: 'PATIENT', createdOn: day(-30), selfRegistered: true }),
  ];
  const bankTeam = [bbAdmin, ...staff];
  /** Blood bank staff whose accounts existed on the given day. */
  const staffOn = (date: string) => staff.filter((s) => s.createdOn < date);
  const requestersOn = (date: string) => [...hospitalStaff, ...patients].filter((r) => r.createdOn < date);
  const staffIds = staff.map((s) => s.id);
  const bankTeamIds = bankTeam.map((s) => s.id);

  // ----- Donors -----
  const donors: DonorSim[] = [];
  const groupQueue: BloodGroup[] = GROUP_PLAN.flatMap(([g, n]) => Array<BloodGroup>(n).fill(g));
  // Spread the groups so neighbours differ.
  for (let i = groupQueue.length - 1; i > 0; i--) {
    const j = rnd.int(0, i);
    [groupQueue[i], groupQueue[j]] = [groupQueue[j]!, groupQueue[i]!];
  }
  /** Special cases that show each eligibility rule. Indexes into the donor list. */
  const SPECIAL = { underweight: 74, overAge: 75, underAge: 76, deactivated: 77, selfDeclared: 78, newEligible: 79 } as const;

  for (let i = 0; i < groupQueue.length; i++) {
    const female = i === 0 ? false : rnd.chance(0.32);
    const first = i === 0 ? 'Ali' : female ? rnd.pick(FEMALE_NAMES) : rnd.pick(MALE_NAMES);
    const last = i === 0 ? 'Raza' : rnd.pick(SURNAMES);
    const city = i === 0 ? 'Lahore' : rnd.pick(CITIES);
    let age = rnd.int(19, 52);
    let weight = female ? rnd.int(51, 74) + rnd.pick([0, 0.5]) : rnd.int(58, 96) + rnd.pick([0, 0.5]);
    let createdOn = day(-rnd.int(380, 520));
    let active = true;
    let dob = addDays(addYears(today, -age), -rnd.int(0, 360));
    if (i === SPECIAL.underweight) { weight = 47.5; createdOn = day(-40); }
    if (i === SPECIAL.overAge) { age = 62; dob = addDays(addYears(today, -62), -40); }
    if (i === SPECIAL.underAge) { dob = addDays(addYears(today, -17), -200); createdOn = day(-15); }
    if (i === SPECIAL.deactivated) active = false;
    if (i === SPECIAL.selfDeclared || i === SPECIAL.newEligible) createdOn = day(-rnd.int(3, 12));
    const user = await createUser({
      username: i === 0 ? 'donor.ali' : `${first}.${last}`,
      fullName: `${first} ${last}`,
      role: 'DONOR',
      createdOn,
      selfRegistered: true,
      active,
    });
    const area = rnd.pick(AREAS[city]!);
    const phone = (await trx('users').where({ id: user.id }).first('phone')).phone as string;
    const email = (await trx('users').where({ id: user.id }).first('email')).email as string;
    const created = plusMinutes(userCreated.get(user.id)!, 3);
    const [donorId] = await trx('donors').insert({
      user_id: user.id,
      donor_code: `TMP-${randomBytes(6).toString('hex')}`,
      gender: female ? 'Female' : 'Male',
      date_of_birth: dob,
      weight_kg: weight,
      blood_group: groupQueue[i]!,
      phone,
      address: `House ${rnd.int(1, 480)}, Street ${rnd.int(1, 30)}, ${area}`,
      city,
      last_donation_date: null,
      last_donation_confirmed: false,
      eligibility_status: 'Unknown',
      created_at: created,
      updated_at: created,
    });
    const code = `DNR-${pad(donorId!, 6)}`;
    await trx('donors').where({ id: donorId }).update({ donor_code: code });
    audit(created, user.id, 'DONOR_PROFILE_CREATED', 'donor', donorId!, {
      donorCode: code,
      fullName: user.fullName,
      gender: female ? 'Female' : 'Male',
      dateOfBirth: dob,
      weightKg: weight,
      bloodGroup: groupQueue[i],
      city,
    });
    donors.push({
      id: donorId!, userId: user.id, code, fullName: user.fullName, gender: female ? 'Female' : 'Male', dob, weight,
      group: groupQueue[i]!, city, phone, email, createdOn, active, donations: [], flaggedOn: null, clearedOn: null, selfDeclaredLast: null,
    });
  }
  const isSpecial = (idx: number) => idx >= SPECIAL.underweight && idx !== SPECIAL.deactivated;

  /** Eligibility of a donor on a given day, using only what was known before that day. */
  const eligibilityOn = (d: DonorSim, date: string) => {
    const before = d.donations.filter((x) => x <= date);
    const last = before.length ? before[before.length - 1]! : d.selfDeclaredLast;
    const flagged = !!d.flaggedOn && d.flaggedOn <= date && !(d.clearedOn && d.clearedOn <= date);
    return evaluateEligibility({ dateOfBirth: d.dob, weightKg: d.weight, lastDonationDate: last, screeningFlagged: flagged }, rules, date);
  };

  // ----- Donation camps -----
  interface CampSim { id: number; date: string; city: string; status: string }
  const camps: CampSim[] = [];
  async function createCamp(c: { name: string; offset: number; location: string; city: string; status: 'Planned' | 'Completed' | 'Cancelled'; notes: string; targets: BloodGroup[]; createdOffset: number; closeNote?: string }) {
    const created = at(day(c.createdOffset), 15, 20);
    const [id] = await trx('donation_camps').insert({
      name: c.name,
      camp_date: day(c.offset),
      location: c.location,
      city: c.city,
      target_groups: c.targets.join(','),
      status: 'Planned',
      notes: c.notes,
      created_by: bbAdmin.id,
      created_at: created,
      updated_at: created,
    });
    audit(created, bbAdmin.id, 'CAMP_CREATED', 'donation_camp', id!, { name: c.name, campDate: day(c.offset), location: c.location, city: c.city, targetGroups: c.targets, notes: c.notes });
    camps.push({ id: id!, date: day(c.offset), city: c.city, status: c.status });
    return { id: id!, ...c };
  }
  const campOld = await createCamp({ name: 'University of the Punjab Blood Drive', offset: -110, location: 'Student Centre, New Campus', city: 'Lahore', status: 'Completed', notes: 'Joint drive with the university welfare society.', targets: ['O+', 'B+', 'A+', 'O-'], createdOffset: -140, closeNote: 'Good turnout from final-year students.' });
  const campRecent = await createCamp({ name: 'Packages Mall Community Camp', offset: -20, location: 'Ground floor atrium, Walton Road', city: 'Lahore', status: 'Completed', notes: 'Mobile van and two donation couches.', targets: ['O-', 'B-', 'A-', 'AB-'], createdOffset: -45, closeNote: 'Negative groups prioritised as planned.' });
  const campCancelled = await createCamp({ name: 'Satellite Town Mosque Drive', offset: -60, location: 'Jamia Masjid community hall', city: 'Rawalpindi', status: 'Cancelled', notes: 'Planned with the local welfare committee.', targets: ['O+', 'B+'], createdOffset: -90, closeNote: 'Cancelled due to heavy rain warning.' });
  const campNext = await createCamp({ name: 'FAST University Islamabad Drive', offset: 9, location: 'Main auditorium lobby, H-11', city: 'Islamabad', status: 'Planned', notes: 'Expect around 60 donors. Bring extra donor forms.', targets: ['O-', 'B-', 'AB-'], createdOffset: -12 });
  const campLater = await createCamp({ name: 'Model Town Park Weekend Camp', offset: 24, location: 'Model Town Park, near gate 2', city: 'Lahore', status: 'Planned', notes: 'Weekend family event with the residents society.', targets: ['A-', 'O-', 'O+'], createdOffset: -4 });

  // ----- Planned donation dates (the timeline the recorder replays) -----
  interface PlannedDonation { donor: DonorSim; date: string; campId: number | null }
  const planned: PlannedDonation[] = [];
  const campOldDonors = new Set<number>();
  const campRecentDonors = new Set<number>();
  donors.forEach((d, idx) => {
    if (isSpecial(idx)) return;
    if (idx === SPECIAL.deactivated) {
      planned.push({ donor: d, date: day(-300), campId: null }, { donor: d, date: day(-170), campId: null });
      return;
    }
    if (idx === 0) {
      // The main demo donor (donor.ali): a regular donor, last visit about a month ago.
      for (const offset of [-33, -200, -330]) planned.push({ donor: d, date: day(offset), campId: null });
      return;
    }
    // Negative groups are favoured for the recent camp (its target groups).
    const negative = d.group.endsWith('-');
    let last: number | null;
    if (campRecentDonors.size < 14 && (negative || rnd.chance(0.3)) && d.city === 'Lahore') {
      last = -20;
      campRecentDonors.add(d.id);
    } else if (rnd.chance(0.6)) {
      last = -rnd.int(1, 34);
      if (last === -20) last = -21;
    } else if (rnd.chance(0.75)) {
      last = -rnd.int(36, 200);
    } else last = null; // registered, never donated
    if (last === null) return;
    const dates: number[] = [last];
    let t = last;
    while (true) {
      t -= rnd.int(rules.minIntervalDays + 5, rules.minIntervalDays + 110);
      if (t < -365) break;
      if (rnd.chance(0.8)) dates.push(t);
    }
    for (const offset of dates) {
      let campId: number | null = null;
      if (offset === -20) campId = campRecent.id;
      planned.push({ donor: d, date: day(offset), campId });
    }
  });
  // Move a handful of donations onto the older camp's date (only where the 90-day rule still holds).
  for (const d of donors) {
    if (campOldDonors.size >= 9) break;
    const mine = planned.filter((p) => p.donor === d).map((p) => p.date).sort();
    const target = campOld.offset;
    const near = planned.find((p) => p.donor === d && Math.abs(daysDiff(p.date, day(target))) <= 45);
    if (!near || d.city !== 'Lahore') continue;
    const others = mine.filter((x) => x !== near.date);
    if (others.every((x) => Math.abs(daysDiff(x, day(target))) >= rules.minIntervalDays + 2)) {
      near.date = day(target);
      near.campId = campOld.id;
      campOldDonors.add(d.id);
    }
  }
  planned.sort((a, b) => (a.date === b.date ? a.donor.id - b.donor.id : a.date < b.date ? -1 : 1));
  // Donors must exist before they donate.
  const originalCreatedOn = new Map(donors.map((d) => [d.id, d.createdOn]));
  for (const p of planned) if (p.date <= p.donor.createdOn) p.donor.createdOn = addDays(p.date, -rnd.int(2, 20));
  for (const d of donors) {
    const created = at(d.createdOn, 12, 0);
    if (d.createdOn === originalCreatedOn.get(d.id)) continue;
    await trx('donors').where({ id: d.id }).update({ created_at: plusMinutes(created, 3), updated_at: plusMinutes(created, 3) });
    await trx('users').where({ id: d.userId }).update({ created_at: created, updated_at: created });
    userCreated.set(d.userId, created);
    // Keep the sign-up entries of the audit trail on the same (earlier) day.
    for (const a of audits) {
      if (a.user_id !== d.userId) continue;
      if (a.action === 'USER_REGISTERED') a.created_at = created;
      else if (a.action === 'LOGIN') a.created_at = plusMinutes(created, 1);
      else if (a.action === 'DONOR_PROFILE_CREATED') a.created_at = plusMinutes(created, 3);
    }
  }

  // ----- Record donations (replaying the rules of recordDonation) -----
  const units: UnitSim[] = [];
  const usedUnitCodes = new Set<string>((await trx('blood_units').select('unit_code')).map((r: { unit_code: string }) => r.unit_code));
  const perDay = new Map<string, number>();
  let failuresLeft = 4;
  for (const p of planned) {
    const d = p.donor;
    const check = eligibilityOn(d, p.date);
    if (!check.eligible) continue; // the API would refuse this donation too
    const fail = failuresLeft > 0 && p.date < day(-40) && rnd.chance(0.05);
    if (fail) failuresLeft--;
    const volume = volumeOf();
    const seq = (perDay.get(p.date) ?? 0) + 1;
    perDay.set(p.date, seq);
    let unitCode = `BU-${p.date.replaceAll('-', '')}-${pad(seq, 3)}`;
    while (usedUnitCodes.has(unitCode)) unitCode += 'A';
    usedUnitCodes.add(unitCode);
    const recorder = rnd.pick(staffOn(p.date));
    const when = at(p.date, p.campId ? rnd.int(10, 15) : rnd.int(9, 17), rnd.int(0, 59));
    const notes = fail ? rnd.pick(FAIL_NOTES) : rnd.chance(0.15) ? rnd.pick(['Haemoglobin 14.1 g/dL, BP 120/80.', 'First-time donor, tolerated well.', 'Mild dizziness after donation, rested 15 minutes.', 'Regular donor.']) : null;
    const [donationId] = await trx('donations').insert({
      donor_id: d.id,
      camp_id: p.campId,
      donation_date: p.date,
      volume_ml: volume,
      screening_result: fail ? 'Failed' : 'Passed',
      screening_notes: notes,
      recorded_by: recorder.id,
      screened_by: recorder.id,
      created_at: when,
    });
    const expiry = addDays(p.date, shelfLife);
    const status = fail ? 'Discarded' : 'Available';
    const discardReason = fail ? `Failed screening: ${notes}`.slice(0, 255) : null;
    const [unitId] = await trx('blood_units').insert({
      unit_code: unitCode,
      donation_id: donationId,
      blood_group: d.group,
      collection_date: p.date,
      expiry_date: expiry,
      volume_ml: volume,
      status,
      discard_reason: discardReason,
      created_at: when,
      updated_at: when,
    });
    audit(when, recorder.id, 'UNIT_CREATED', 'blood_unit', unitId!, { unitCode, donationId, status, reason: fail ? discardReason : 'Passed screening' }, { status: null });
    units.push({ id: unitId!, code: unitCode, group: d.group, collected: p.date, expiry, status });
    d.donations.push(p.date);
    audit(when, recorder.id, 'DONATION_RECORDED', 'donation', donationId!, {
      donorCode: d.code, donationDate: p.date, volumeMl: volume, unitCode, screeningResult: fail ? 'Failed' : 'Passed', unitStatus: status, expiryDate: expiry, campId: p.campId,
    });
    if (fail) {
      d.flaggedOn = p.date;
      audit(plusMinutes(when, 1), recorder.id, 'DONOR_SCREENING_FLAGGED', 'donor', d.id, { donationId });
      // Some flags are reviewed and cleared by the administrator a month later; the
      // second one stays flagged so the "screening" eligibility rule can be seen.
      if (failuresLeft !== 2) {
        d.clearedOn = addDays(p.date, 30);
      }
    }
  }

  // ----- Special donors -----
  const selfDeclared = donors[SPECIAL.selfDeclared]!;
  selfDeclared.selfDeclaredLast = day(-60); // told us they gave blood elsewhere 2 months ago, not confirmed yet
  const overAge = donors[SPECIAL.overAge]!;

  // ----- Requests (replayed in date order against the stock built above) -----
  const unitAvailableOn = (u: UnitSim, date: string) => u.status === 'Available' && u.collected <= date && u.expiry >= date;
  const issuableOn = (group: BloodGroup, date: string) => {
    const ok = compatibleDonorGroups(group);
    return units
      .filter((u) => ok.includes(u.group) && unitAvailableOn(u, date))
      .sort((a, b) => (a.expiry === b.expiry ? a.id - b.id : a.expiry < b.expiry ? -1 : 1));
  };

  const PATIENT_NAMES = ['Muhammad Akram', 'Shazia Parveen', 'Abdul Rasheed', 'Nasreen Bibi', 'Ghulam Mustafa', 'Rukhsana Kausar', 'Baby of Sadia', 'Muhammad Yousaf', 'Tahira Begum', 'Arif Hussain', 'Samina Yasmin', 'Zubair Ahmed', 'Parveen Akhtar', 'Allah Ditta', 'Shamim Ara', 'Waseem Abbas', 'Kausar Perveen', 'Riaz Ahmed', 'Bushra Naz', 'Liaquat Ali', 'Aslam Pervaiz', 'Farzana Kanwal', 'Muhammad Bashir', 'Saima Noreen', 'Iftikhar Hussain', 'Robina Kousar', 'Shahid Mehmood', 'Asma Batool', 'Khalid Javed', 'Naseem Akhtar', 'Tanveer Ahmed', 'Mumtaz Begum'];
  const NOTES = ['Thalassaemia major, monthly transfusion.', 'Elective knee replacement.', 'Road traffic accident, ongoing bleeding.', 'Post-partum haemorrhage.', 'Dengue with low platelets; whole blood advised.', 'Open-heart surgery scheduled.', 'Chronic kidney disease, Hb 6.8 g/dL.', 'Caesarean section, cross-match done.', null, null, null];
  const REJECT_REASONS = ['Duplicate of an earlier request for the same patient.', 'Patient was transferred to another hospital before issue.', "Doctor's requisition form was missing; please submit a new request with it.", 'Request cancelled by the treating doctor.'];
  const GROUP_WEIGHTS: BloodGroup[] = ['O+', 'O+', 'O+', 'O+', 'B+', 'B+', 'B+', 'B+', 'A+', 'A+', 'A+', 'AB+', 'AB+', 'O-', 'B-', 'A-'];

  interface RequestPlan {
    offset: number; // creation day
    hour: number;
    requester: DemoUser;
    hospitalId: number;
    group: BloodGroup;
    units: number;
    urgency: 'Normal' | 'Urgent' | 'Critical';
    requiredOffset: number;
    outcome: 'pending' | 'approve' | 'fulfil' | 'reject';
    issueNow?: number; // for 'approve': units to issue now (partial)
    rejectReason?: string;
    patient: string;
    notes: string | null;
  }
  const plans: RequestPlan[] = [];
  let pi = 0;
  const nextPatient = () => PATIENT_NAMES[pi++ % PATIENT_NAMES.length]!;
  // History: about one request every 12 days over the past year.
  for (let offset = -340; offset <= -9; offset += rnd.int(7, 16)) {
    const requester = rnd.pick(requestersOn(day(offset)));
    const urgency = rnd.pick(['Normal', 'Normal', 'Normal', 'Urgent', 'Urgent', 'Critical'] as const);
    plans.push({
      offset,
      hour: rnd.int(8, 20),
      requester,
      hospitalId: requester.hospitalId ?? rnd.pick(activeHospitalIds),
      group: rnd.pick(GROUP_WEIGHTS),
      units: rnd.pick([1, 1, 2, 2, 2, 3, 4]),
      urgency,
      requiredOffset: offset + (urgency === 'Normal' ? rnd.int(2, 6) : urgency === 'Urgent' ? 1 : 0),
      outcome: rnd.chance(0.12) ? 'reject' : 'fulfil',
      rejectReason: rnd.pick(REJECT_REASONS),
      patient: nextPatient(),
      notes: rnd.pick(NOTES),
    });
  }
  // Current queue: one request in each state, so every screen has something to show.
  const [hsGreen, hsCity, hsRavi, hsMargalla, hsPotohar] = hospitalStaff as [DemoUser, DemoUser, DemoUser, DemoUser, DemoUser];
  const [pZainab, pHamza, pMaryam, pFaisal, pNoor] = patients as [DemoUser, DemoUser, DemoUser, DemoUser, DemoUser];
  plans.push(
    { offset: -7, hour: 11, requester: hsCity, hospitalId: hsCity.hospitalId!, group: 'O+', units: 2, urgency: 'Normal', requiredOffset: -5, outcome: 'fulfil', patient: 'Muhammad Akram', notes: 'Elective knee replacement.' },
    { offset: -6, hour: 16, requester: pZainab, hospitalId: hospitalIds[2]!, group: 'B+', units: 2, urgency: 'Urgent', requiredOffset: -5, outcome: 'reject', rejectReason: 'Duplicate of an earlier request for the same patient.', patient: 'Zainab Akhtar', notes: null },
    { offset: -5, hour: 10, requester: hsMargalla, hospitalId: hsMargalla.hospitalId!, group: 'A+', units: 3, urgency: 'Urgent', requiredOffset: -4, outcome: 'fulfil', patient: 'Samina Yasmin', notes: 'Open-heart surgery scheduled.' },
    { offset: -4, hour: 13, requester: pHamza, hospitalId: hospitalIds[1]!, group: 'B-', units: 4, urgency: 'Urgent', requiredOffset: 0, outcome: 'approve', issueNow: 1, patient: 'Hamza Rehman (father)', notes: 'Thalassaemia major, monthly transfusion.' },
    { offset: -3, hour: 9, requester: hsPotohar, hospitalId: hsPotohar.hospitalId!, group: 'AB+', units: 2, urgency: 'Normal', requiredOffset: 3, outcome: 'approve', issueNow: 0, patient: 'Waseem Abbas', notes: 'Caesarean section, cross-match done.' },
    { offset: -2, hour: 15, requester: pMaryam, hospitalId: hospitalIds[0]!, group: 'B+', units: 2, urgency: 'Urgent', requiredOffset: 0, outcome: 'pending', patient: 'Maryam Iqbal (mother)', notes: 'Chronic kidney disease, Hb 6.8 g/dL.' },
    { offset: -1, hour: 21, requester: hsGreen, hospitalId: hsGreen.hospitalId!, group: 'O-', units: 4, urgency: 'Critical', requiredOffset: 0, outcome: 'pending', patient: 'Road accident patient (unknown, male ~30)', notes: 'Road traffic accident, ongoing bleeding. O negative only until cross-match.' },
    { offset: -1, hour: 11, requester: pFaisal, hospitalId: hospitalIds[1]!, group: 'A+', units: 1, urgency: 'Normal', requiredOffset: 4, outcome: 'pending', patient: 'Faisal Qureshi (brother)', notes: null },
    { offset: -1, hour: 17, requester: hsRavi, hospitalId: hsRavi.hospitalId!, group: 'O+', units: 3, urgency: 'Normal', requiredOffset: 7, outcome: 'pending', patient: 'Bushra Naz', notes: 'Post-partum haemorrhage risk, placenta praevia.' },
    { offset: -1, hour: 19, requester: pNoor, hospitalId: hospitalIds[3]!, group: 'AB-', units: 2, urgency: 'Urgent', requiredOffset: 1, outcome: 'pending', patient: 'Noor Fatima (aunt)', notes: 'Planned surgery, rare group.' },
  );
  plans.sort((a, b) => a.offset - b.offset || a.hour - b.hour);

  const requestIds: Record<string, number> = {};
  const issueUnits = async (requestId: number, code: string, group: BloodGroup, count: number, date: string, when: Date, by: DemoUser, recipient: string, row: { requested: number; issued: number }) => {
    // Stock is checked on the day the units actually leave (which may be after midnight).
    const chosen = issuableOn(group, date > localToday(when) ? date : localToday(when)).slice(0, count);
    if (chosen.length === 0) return 0;
    for (const u of chosen) u.status = 'Issued';
    const issuedAt = new Date(when.getTime());
    issuedAt.setMilliseconds(0);
    await trx('blood_units')
      .whereIn('id', chosen.map((u) => u.id))
      .update({ status: 'Issued', request_id: requestId, issued_by: by.id, issued_at: issuedAt, issued_to: recipient, updated_at: when });
    for (const u of chosen) audit(when, by.id, 'UNIT_ISSUED', 'blood_unit', u.id, { status: 'Issued', reason: `Issued for ${code}` }, { unitCode: u.code, status: 'Available' });
    const issuedTotal = row.issued + chosen.length;
    const fulfilled = issuedTotal === row.requested;
    await trx('blood_requests').where({ id: requestId }).update({ units_issued: issuedTotal, status: fulfilled ? 'Fulfilled' : 'Approved', updated_at: when });
    audit(
      when,
      by.id,
      'BLOOD_ISSUED',
      'blood_request',
      requestId,
      { unitsIssued: issuedTotal, unitCodes: chosen.map((u) => u.code), recipientName: recipient, status: fulfilled ? 'Fulfilled' : 'Approved', reason: `Issued ${chosen.length} unit(s): ${chosen.map((u) => u.code).join(', ')}` },
      { unitsIssued: row.issued, status: 'Approved' },
    );
    row.issued = issuedTotal;
    return chosen.length;
  };

  for (const p of plans) {
    const date = day(p.offset);
    const created = at(date, p.hour, rnd.int(0, 59));
    const available = issuableOn(p.group, date).length;
    const shortage = available < p.units;
    const hospital = HOSPITALS[hospitalIds.indexOf(p.hospitalId)]!;
    const [id] = await trx('blood_requests').insert({
      request_code: `TMP-${randomBytes(6).toString('hex')}`,
      requester_id: p.requester.id,
      patient_name: p.patient,
      hospital_id: p.hospitalId,
      blood_group: p.group,
      units_requested: p.units,
      units_issued: 0,
      urgency: p.urgency,
      required_date: day(p.requiredOffset),
      status: 'Pending',
      notes: p.notes,
      shortage_flagged: shortage,
      created_at: created,
      updated_at: created,
    });
    const code = `REQ-${pad(id!, 6)}`;
    requestIds[`${p.offset}:${p.group}:${p.hour}`] = id!;
    await trx('blood_requests').where({ id }).update({ request_code: code });
    audit(
      created,
      p.requester.id,
      'REQUEST_CREATED',
      'blood_request',
      id!,
      {
        code, patientName: p.patient, bloodGroup: p.group, unitsRequested: p.units, urgency: p.urgency, requiredDate: day(p.requiredOffset), hospitalId: p.hospitalId, shortage, availableAtCreation: available,
        status: 'Pending', ...(shortage ? { reason: `Shortage: ${available} compatible unit(s) available` } : {}),
      },
      { status: null },
    );
    const link = `/app/requests/${id}`;
    const summary = `${p.units} unit(s) of ${p.group} for ${hospital.name}, needed by ${day(p.requiredOffset)}.`;
    if (p.urgency !== 'Normal') notify([bbAdmin.id], created, { type: 'URGENT_REQUEST', title: `${p.urgency} request ${code}`, body: summary, link });
    if (shortage) notify(bankTeamIds, created, { type: 'SHORTAGE', title: `Shortage for ${code}`, body: `Only ${available} compatible unit(s) available. ${summary}`, link });
    notify(staffIds, created, { type: 'NEW_REQUEST', title: `New request ${code}`, body: summary, link });

    if (p.outcome === 'pending') continue;
    const handler = p.urgency === 'Critical' ? bbAdmin : rnd.pick(staffOn(date));
    const decided = plusMinutes(created, p.urgency === 'Normal' ? rnd.int(60, 300) : rnd.int(10, 45));

    // Nothing compatible in stock: the request is rejected (history only).
    const outcome = p.outcome === 'fulfil' && available === 0 && p.offset < -8 ? 'reject' : p.outcome;
    const reason = outcome !== p.outcome ? 'No compatible units in stock before the required date; family referred to the regional blood centre.' : p.rejectReason!;
    if (outcome === 'reject') {
      await trx('blood_requests').where({ id }).update({ status: 'Rejected', rejection_reason: reason, updated_at: decided });
      audit(decided, handler.id, 'REQUEST_REJECTED', 'blood_request', id!, { status: 'Rejected', reason }, { status: 'Pending' });
      notify([p.requester.id], decided, { type: 'REQUEST_STATUS', title: `${code}: rejected`, body: `Your blood request was rejected. Reason: ${reason}`, link });
      continue;
    }

    await trx('blood_requests').where({ id }).update({ status: 'Approved', updated_at: decided });
    audit(decided, handler.id, 'REQUEST_APPROVED', 'blood_request', id!, { status: 'Approved' }, { status: 'Pending' });
    notify([p.requester.id], decided, { type: 'REQUEST_STATUS', title: `${code}: approved`, body: 'Your blood request was approved. Units will be issued shortly.', link });

    const row = { requested: p.units, issued: 0 };
    const recipient = p.requester.role === 'PATIENT' ? p.requester.fullName : `${p.requester.fullName} (${hospital.name})`;
    const issueNotice = async (when: Date) => {
      const fulfilled = row.issued === row.requested;
      notify([p.requester.id], when, {
        type: 'REQUEST_STATUS',
        title: `${code}: ${fulfilled ? 'fulfilled' : 'partly issued'}`,
        body: fulfilled ? `All ${row.requested} unit(s) have been issued to ${recipient}.` : `${row.issued} of ${row.requested} unit(s) have been issued to ${recipient}. The rest will follow when stock is available.`,
        link,
      });
    };
    if (outcome === 'approve') {
      if (p.issueNow) {
        const when = plusMinutes(decided, 40);
        if (await issueUnits(id!, code, p.group, p.issueNow, date, when, handler, recipient, row)) await issueNotice(when);
      }
      continue;
    }
    // fulfil: issue what the stock allows; the rest follows when new units arrive (up to 10 days).
    let when = plusMinutes(decided, rnd.int(20, 90));
    if (await issueUnits(id!, code, p.group, p.units, date, when, handler, recipient, row)) await issueNotice(when);
    for (let extra = 1; row.issued < row.requested && extra <= 10 && p.offset + extra < 0; extra++) {
      when = at(day(p.offset + extra), 11, 15);
      if (await issueUnits(id!, code, p.group, row.requested - row.issued, day(p.offset + extra), when, handler, recipient, row)) await issueNotice(when);
    }
  }

  // ----- Expiry job: units past their expiry date leave stock -----
  const expiredByDay = new Map<string, UnitSim[]>();
  for (const u of units) {
    if (u.status === 'Available' && u.expiry < today) {
      u.status = 'Expired';
      const runDay = addDays(u.expiry, 1);
      expiredByDay.set(runDay, [...(expiredByDay.get(runDay) ?? []), u]);
    }
  }
  for (const [runDay, list] of expiredByDay) {
    const when = at(runDay, 0, 5);
    await trx('blood_units').whereIn('id', list.map((u) => u.id)).update({ status: 'Expired', updated_at: when });
    for (const u of list) audit(when, null, 'UNIT_EXPIRED', 'blood_unit', u.id, { status: 'Expired', reason: 'Passed expiry date' }, { unitCode: u.code, status: 'Available' });
  }

  // ----- Manual discards (UC-04 5a): two expired units and one damaged bag -----
  const discards: { unit: UnitSim; reason: string; when: Date }[] = [];
  const expiredUnits = units.filter((u) => u.status === 'Expired').sort((a, b) => (a.expiry < b.expiry ? 1 : -1));
  for (const u of expiredUnits.slice(0, 2)) discards.push({ unit: u, reason: 'Expired unit removed from the fridge and sent for incineration.', when: at(addDays(u.expiry, 2), 10, 30) });
  const damaged = units.filter((u) => u.status === 'Available' && u.collected < day(-3)).sort((a, b) => b.id - a.id)[0];
  if (damaged) discards.push({ unit: damaged, reason: 'Bag leakage found during daily storage check.', when: at(day(-2), 9, 45) });
  for (const x of discards) {
    const by = rnd.pick(staffOn(today));
    const from = x.unit.status;
    x.unit.status = 'Discarded';
    await trx('blood_units').where({ id: x.unit.id }).update({ status: 'Discarded', discard_reason: x.reason, updated_at: x.when });
    audit(x.when, by.id, 'UNIT_DISCARDED', 'blood_unit', x.unit.id, { status: 'Discarded', reason: x.reason }, { unitCode: x.unit.code, status: from });
  }

  // ----- Camps: close the past ones -----
  for (const c of [campOld, campRecent]) {
    const when = at(day(c.offset), 18, 30);
    await trx('donation_camps').where({ id: c.id }).update({ status: 'Completed', notes: `${c.notes}\nCompleted: ${c.closeNote}`, updated_at: when });
    audit(when, bbAdmin.id, 'CAMP_COMPLETED', 'donation_camp', c.id, { status: 'Completed', note: c.closeNote }, { status: 'Planned' });
  }
  {
    const when = at(day(campCancelled.offset - 2), 17, 0);
    await trx('donation_camps').where({ id: campCancelled.id }).update({ status: 'Cancelled', notes: `${campCancelled.notes}\nCancelled: ${campCancelled.closeNote}`, updated_at: when });
    audit(when, bbAdmin.id, 'CAMP_CANCELLED', 'donation_camp', campCancelled.id, { status: 'Cancelled', note: campCancelled.closeNote }, { status: 'Planned' });
  }
  // The later camp's location was changed once after planning.
  audit(at(day(-2), 14, 5), bbAdmin.id, 'CAMP_UPDATED', 'donation_camp', campLater.id, { location: campLater.location }, { location: 'Model Town Park, main gate' });
  void campNext;

  // ----- Screening flags: save and clear -----
  for (const d of donors) {
    if (!d.flaggedOn) continue;
    if (d.clearedOn) {
      const when = at(d.clearedOn, 12, 10);
      const reason = 'Repeat test at the reference laboratory was negative; donor counselled.';
      await trx('donors').where({ id: d.id }).update({ screening_flagged: false, screening_flagged_at: at(d.flaggedOn, 16, 0), screening_flag_cleared_reason: reason, screening_flag_cleared_by: bbAdmin.id, screening_flag_cleared_at: when });
      audit(when, bbAdmin.id, 'SCREENING_FLAG_CLEARED', 'donor', d.id, { screeningFlagged: false, reason }, { screeningFlagged: true });
    } else {
      await trx('donors').where({ id: d.id }).update({ screening_flagged: true, screening_flagged_at: at(d.flaggedOn, 16, 0) });
    }
  }

  // ----- Donor alerts (FR-11) -----
  const responseHash = () => createHash('sha256').update(randomBytes(32)).digest('hex');
  /** Token hashes of each alert's rows, to give every row its alert number once the rows have ids. */
  const alertGroups: string[][] = [];
  async function sendAlert(opts: { offset: number; hour: number; by: DemoUser; group: BloodGroup; requestId: number | null; message: string; channels: ('Email' | 'SMS')[]; maxDonors: number; failEmailFor?: number; responses: ('Accepted' | 'Declined' | 'Pending')[]; first?: DonorSim }) {
    const date = day(opts.offset);
    const okGroups = compatibleDonorGroups(opts.group);
    // Same checks as the API: compatible group, active account, eligible on the day.
    const rank = (d: DonorSim) => (d === opts.first ? 0 : d.group === opts.group ? 1 : 2);
    const chosen = donors
      .filter((d) => d.active && okGroups.includes(d.group) && d.createdOn < date && eligibilityOn(d, date).eligible)
      .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      .slice(0, opts.maxDonors);
    if (chosen.length === 0) return;
    const created = at(date, opts.hour, 5);
    const alertId = alertPlaceholder(alertGroups.length);
    const hashes: string[] = [];
    alertGroups.push(hashes);
    const ageDays = (now.getTime() - created.getTime()) / 86_400_000;
    chosen.forEach((d, i) => {
      const response = opts.responses[i] ?? 'Pending';
      const respondedAt = response === 'Pending' ? null : plusMinutes(created, 25 + i * 17);
      const emailFailed = opts.channels.includes('Email') && opts.failEmailFor === i;
      const tokenHash = responseHash();
      hashes.push(tokenHash);
      // One notification row per donor: it is both the bell message and the alert delivery record.
      notifications.push({
        user_id: d.userId,
        type: 'DONOR_ALERT',
        title: `Blood needed: ${opts.group}`,
        body: opts.message,
        link: '/app/donor/alerts',
        read_at: respondedAt ?? (ageDays > 3 ? plusMinutes(created, 120) : null),
        created_at: created,
        alert_id: null,
        request_id: opts.requestId,
        blood_group: opts.group,
        sent_by: opts.by.id,
        email_status: opts.channels.includes('Email') ? (emailFailed ? 'Failed' : 'Sent') : null,
        sms_status: opts.channels.includes('SMS') ? 'Sent' : null,
        delivery_error: emailFailed ? 'Email: Mailbox unavailable: 550 recipient address rejected' : null,
        delivered_at: opts.channels.length > (emailFailed ? 1 : 0) ? plusMinutes(created, 1) : null,
        response,
        responded_at: respondedAt,
        response_token_hash: tokenHash,
      });
      if (response !== 'Pending') {
        audit(respondedAt!, d.userId, 'DONOR_ALERT_RESPONSE', 'donor_alert', alertId, { donorCode: d.code, response });
        if (response === 'Accepted') notify([opts.by.id], respondedAt!, { type: 'DONOR_RESPONSE', title: `Donor ${d.code} accepted`, body: 'A donor agreed to donate. Contact them to arrange the visit.', link: `/app/donor-alerts/${alertId}` });
      }
    });
    audit(created, opts.by.id, 'DONOR_ALERT_SENT', 'donor_alert', alertId, { bloodGroup: opts.group, requestId: opts.requestId, channels: opts.channels, donorCodes: chosen.map((d) => d.code) });
  }
  const criticalId = requestIds[`-1:O-:21`] ?? null;
  const thalId = requestIds[`-4:B-:13`] ?? null;
  await sendAlert({ offset: -95, hour: 11, by: staff[0]!, group: 'A+', requestId: null, message: 'A+ stock is running low before the holidays. If you are free this week, please visit the blood bank between 9 AM and 5 PM.', channels: ['Email'], maxDonors: 8, failEmailFor: 3, responses: ['Accepted', 'Declined', 'Accepted', 'Pending', 'Declined', 'Accepted'], first: donors[0] });
  await sendAlert({ offset: -4, hour: 15, by: staff[1]!, group: 'B-', requestId: thalId, message: 'A thalassaemia patient needs B negative blood this week. Please reply if you can donate.', channels: ['Email', 'SMS'], maxDonors: 5, responses: ['Accepted', 'Pending', 'Declined'] });
  await sendAlert({ offset: -1, hour: 22, by: bbAdmin, group: 'O-', requestId: criticalId, message: 'URGENT: O negative blood needed tonight for a road accident patient at Green Crescent General Hospital. Please come to the blood bank if you can.', channels: ['Email', 'SMS'], maxDonors: 6, responses: ['Accepted', 'Declined'] });

  // ----- Donor rows: last donation date and saved eligibility (as the API stores them) -----
  for (const [idx, d] of donors.entries()) {
    const last = d.donations.length ? d.donations[d.donations.length - 1]! : d.selfDeclaredLast;
    const result = eligibilityOn(d, today);
    await trx('donors').where({ id: d.id }).update({
      last_donation_date: last,
      last_donation_confirmed: d.donations.length > 0 || (last === null && idx % 3 === 0),
      eligibility_status: result.status,
      eligibility_reason: result.eligible ? null : result.reasons.join(' ').slice(0, 255),
      next_eligible_date: result.nextEligibleDate,
      eligibility_checked_at: at(day(-rnd.int(0, 2)), 8, 0),
    });
  }
  void overAge;

  // ----- Contact messages (public Contact page) -----
  const contactRows = [
    { name: 'Rashid Mehmood', email: 'rashid.m@example.com', phone: '03214567890', topic: 'Becoming a donor', message: 'I am 45 and take blood pressure tablets. Can I still donate blood? My BP is normally controlled.', status: 'Closed', offset: -40 },
    { name: 'Sidra Kamal', email: 'sidra.kamal@example.com', phone: null, topic: 'Donation camp', message: 'Our school would like to host a blood donation camp in March for teachers and parents. Who should we contact?', status: 'Read', offset: -18 },
    { name: 'Dr. Nadeem Akhtar', email: 'nadeem.akhtar@example.com', phone: '0423571000', topic: 'Hospital partnership', message: 'We are a 50-bed private hospital in Johar Town and would like to register so our staff can request blood online.', status: 'Read', offset: -9 },
    { name: 'Umer Farooq', email: 'umer.farooq@example.com', phone: '03001112233', topic: 'Blood request', message: 'My father needs 2 units of B+ for surgery next week at City Care. Do I need to bring donors as replacement?', status: 'New', offset: -2 },
    { name: 'Hafsa Noor', email: 'hafsa.noor@example.com', phone: null, topic: 'Feedback', message: 'Thank you to the staff at the Packages Mall camp. Everything was clean and quick. Please send reminders by SMS too.', status: 'New', offset: -1 },
    { name: 'Kashif Rana', email: 'kashif.rana@example.com', phone: '03335558899', topic: 'General question', message: 'What are your timings on Sunday? I want to donate platelets if possible.', status: 'New', offset: -1 },
  ];
  for (const c of contactRows) {
    const created = at(day(c.offset), rnd.int(9, 21), rnd.int(0, 59));
    const handled = c.status === 'New' ? null : plusMinutes(created, 60 * rnd.int(2, 20));
    const handler = c.topic === 'Hospital partnership' ? sysAdminId : bbAdmin.id;
    const [id] = await trx('contact_messages').insert({ name: c.name, email: c.email, phone: c.phone, topic: c.topic, message: c.message, status: c.status, handled_by: handled ? handler : null, handled_at: handled, created_at: created });
    audits.push({ user_id: null, action: 'CONTACT_MESSAGE_RECEIVED', entity_type: 'contact_message', entity_id: String(id), old_values: null, new_values: JSON.stringify({ topic: c.topic }), ip_address: '203.0.113.' + rnd.int(2, 250), user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', created_at: created });
    if (handled) audit(handled, handler, 'CONTACT_MESSAGE_STATUS', 'contact_message', id!, { status: c.status }, { status: 'New' });
  }

  // ----- Sign-ins: recent logins for the team, plus a few mistyped passwords -----
  const team = [bbAdmin, ...staff, ...hospitalStaff, ...patients, ...donors.slice(0, 12).map((d) => ({ id: d.userId }))] as { id: number }[];
  for (const u of team) {
    let lastLogin: Date | null = null;
    for (let k = 0; k < 4; k++) {
      const when = at(day(-rnd.int(0, 25)), rnd.int(8, 20), rnd.int(0, 59));
      audit(when, u.id, 'LOGIN', 'user', u.id, null);
      if (!lastLogin || when > lastLogin) lastLogin = when;
    }
    await trx('users').where({ id: u.id }).update({ last_login_at: lastLogin });
  }
  audit(at(day(-6), 8, 55), staff[2]!.id, 'LOGIN_FAILED', 'user', staff[2]!.id, { attempts: 1 });
  audit(at(day(-3), 23, 10), null, 'LOGIN_FAILED', 'user', null, { identifier: 'admin' });
  audit(at(day(-3), 23, 11), null, 'LOGIN_FAILED', 'user', null, { identifier: 'administrator' });
  audit(at(day(-1), 7, 40), patients[1]!.id, 'LOGIN_FAILED', 'user', patients[1]!.id, { attempts: 1 });
  await trx('users').where({ id: patients[1]!.id }).update({ failed_login_count: 1 });
  const deactivated = donors[SPECIAL.deactivated]!;
  audit(at(day(-50), 11, 0), sysAdminId, 'USER_DEACTIVATED', 'user', deactivated.userId, { isActive: false }, { isActive: true });
  audit(new Date(now.getTime() - 1000), sysAdminId, 'DEMO_DATA_LOADED', 'system', null, { note: 'Sample data loaded with npm run db:demo' });

  // ----- Write notifications and the audit trail in time order -----
  notifications.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
  await inChunks(notifications, 300, (c) => trx('notifications').insert(c));
  // Donor alerts: every row of an alert gets the alert number (the id of its first row),
  // and the placeholders in links and audit entries are replaced with it.
  for (const [n, hashes] of alertGroups.entries()) {
    const ids: number[] = await trx('notifications').whereIn('response_token_hash', hashes).pluck('id');
    const alertId = Math.min(...ids);
    await trx('notifications').whereIn('id', ids).update({ alert_id: alertId });
    await trx('notifications').where('link', `/app/donor-alerts/${alertPlaceholder(n)}`).update({ link: `/app/donor-alerts/${alertId}` });
    for (const a of audits) if (a.entity_id === alertPlaceholder(n)) a.entity_id = String(alertId);
  }
  audits.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
  await inChunks(audits, 300, (c) => trx('audit_logs').insert(c));
}

function daysDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}
