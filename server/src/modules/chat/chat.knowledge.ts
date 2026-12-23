/**
 * What the AI assistant knows about this app: the screens each role can open,
 * the current eligibility rules (read from Settings, so answers follow the
 * blood bank's policy) and blood group compatibility. Used for the Claude
 * system prompt and for the built-in FAQ answers when no API key is set.
 */
import { COMPATIBLE_DONORS, ROLE_LABELS, type RoleCode } from '@bbms/shared';
import { getSettings } from '../../lib/settings.js';

export interface Screen {
  path: string;
  name: string;
  what: string;
  roles: RoleCode[] | 'public' | 'all';
}

export const SCREENS: Screen[] = [
  { path: '/', name: 'Home', what: 'overview, blood compatibility chart', roles: 'public' },
  { path: '/register', name: 'Register', what: 'create a Donor, Patient / Attendant or Hospital Staff account; you are signed in straight away', roles: 'public' },
  { path: '/donate', name: 'Donate blood', what: 'quick private check of whether you can donate, tips for the day, where and when to come', roles: 'public' },
  { path: '/about', name: 'About us', what: 'mission and values of the blood bank', roles: 'public' },
  { path: '/faq', name: 'FAQ', what: 'questions and answers about donating, requests, accounts and privacy', roles: 'public' },
  { path: '/contact', name: 'Contact', what: 'phone, emergency number, email, address, hours and a message form', roles: 'public' },
  { path: '/login', name: 'Sign in', what: 'sign in with username or email and password', roles: 'public' },
  { path: '/app', name: 'Dashboard', what: 'your home screen after signing in', roles: 'all' },
  { path: '/app/availability', name: 'Search availability', what: 'how many compatible units are in stock for a blood group', roles: 'all' },
  { path: '/app/donor/profile', name: 'My donor profile', what: 'fill in your details and see your eligibility and next donation date', roles: ['DONOR'] },
  { path: '/app/donor/donations', name: 'My donations', what: 'your donation history', roles: ['DONOR'] },
  { path: '/app/donor/alerts', name: 'Donation requests', what: 'accept or decline urgent donation requests from the blood bank', roles: ['DONOR'] },
  { path: '/app/request-blood', name: 'Request blood', what: 'submit a blood request (patient name, hospital, group, units, urgency, date)', roles: ['PATIENT', 'HOSPITAL_STAFF'] },
  { path: '/app/requests', name: 'My requests / Blood requests', what: 'track request status (Pending, Approved, Fulfilled, Rejected); staff approve, reject and issue', roles: ['PATIENT', 'HOSPITAL_STAFF', 'BB_STAFF', 'BB_ADMIN'] },
  { path: '/app/donors', name: 'Donors', what: 'search donors, check eligibility, clear screening flags', roles: ['BB_STAFF', 'BB_ADMIN'] },
  { path: '/app/donations/new', name: 'Record donation', what: 'record a donation and its screening result; a passed screening adds a blood unit to stock', roles: ['BB_STAFF', 'BB_ADMIN'] },
  { path: '/app/donations', name: 'Donations', what: 'list of recorded donations', roles: ['BB_STAFF', 'BB_ADMIN'] },
  { path: '/app/inventory', name: 'Inventory', what: 'stock per blood group, units, expiry alerts, discard units, minimum stock levels', roles: ['BB_STAFF', 'BB_ADMIN'] },
  { path: '/app/donor-alerts', name: 'Donor alerts', what: 'find matching eligible donors and send email / SMS alerts, see who accepted', roles: ['BB_STAFF', 'BB_ADMIN'] },
  { path: '/app/camps', name: 'Donation camps', what: 'plan and track donation camps', roles: ['BB_STAFF', 'BB_ADMIN'] },
  { path: '/app/reports', name: 'Reports', what: 'stock, donation, request, wastage and shortage reports with PDF export', roles: ['BB_ADMIN'] },
  { path: '/app/messages', name: 'Messages', what: 'messages sent from the website Contact page; mark read or closed', roles: ['SYS_ADMIN', 'BB_ADMIN'] },
  { path: '/app/admin/users', name: 'Users', what: 'create, edit, activate and deactivate accounts and roles', roles: ['SYS_ADMIN'] },
  { path: '/app/admin/hospitals', name: 'Hospitals', what: 'manage the hospital list', roles: ['SYS_ADMIN'] },
  { path: '/app/admin/settings', name: 'Settings', what: 'eligibility rules, expiry window, session and lockout, backup schedule, website details (name, phone, address, hours)', roles: ['SYS_ADMIN'] },
  { path: '/app/admin/backups', name: 'Backups', what: 'take, check, download, upload and restore database backups', roles: ['SYS_ADMIN'] },
  { path: '/app/admin/audit', name: 'Audit log', what: 'who did what and when', roles: ['SYS_ADMIN'] },
];

export function screensFor(role: RoleCode | null): Screen[] {
  return SCREENS.filter((s) => s.roles === 'public' || (role && (s.roles === 'all' || s.roles.includes(role))));
}

export async function rules() {
  const s = await getSettings();
  return {
    minAge: Number(s.min_donor_age),
    maxAge: Number(s.max_donor_age),
    minWeight: Number(s.min_donor_weight_kg),
    intervalDays: Number(s.min_donation_interval_days),
    shelfLifeDays: Number(s.unit_shelf_life_days),
    expiryAlertDays: Number(s.expiry_alert_days),
  };
}

export function compatibilityText(): string {
  return Object.entries(COMPATIBLE_DONORS)
    .map(([recipient, donors]) => `${recipient} can receive ${donors.join(', ')}`)
    .join('; ');
}

/** Stable system prompt (cached by the API between turns). Per-visitor details go in a separate block. */
export async function systemPrompt(): Promise<string> {
  const r = await rules();
  const screens = SCREENS.map((s) => `- ${s.name} (${s.path}): ${s.what}. Who: ${s.roles === 'public' ? 'anyone' : s.roles === 'all' ? 'every signed-in user' : s.roles.map((x) => ROLE_LABELS[x]).join(', ')}.`).join('\n');
  return `You are the help assistant inside a Blood Donor & Blood Bank Management System web app. You help visitors, donors, patients, hospital staff, blood bank staff and administrators understand blood donation and use this app.

How to answer:
- Be warm, clear and short: 2 to 6 sentences, or a short list of steps. Plain language; many users are not technical.
- When pointing to a screen, give a Markdown link with the app path, for example [My donor profile](/app/donor/profile). Only link paths from the list below, and only ones the visitor's role can open (say "sign in as a donor" etc. otherwise).
- Use **bold** for key words. No headings, no tables.
- You cannot see or change records, and cannot book, approve or submit anything. Explain how the visitor can do it in the app.
- Never ask for passwords, CNIC numbers or medical records. If someone describes an emergency, tell them to contact a hospital or emergency services right away, then explain how to submit an urgent request.
- For medical questions beyond general donation guidance, say a doctor or blood bank staff must decide; the final eligibility decision is always made by blood bank staff at screening.
- Stay on topic (blood donation, blood requests, this app). Politely decline unrelated tasks.
- Reply in the language the visitor writes in.

Donor eligibility rules set by this blood bank (checked automatically by the app):
- Age ${r.minAge} to ${r.maxAge} years.
- Weight at least ${r.minWeight} kg.
- At least ${r.intervalDays} days since the last whole-blood donation.
- A failed health screening flags the donor until blood bank staff clear the flag.
- Donors see their status and next eligible date on My donor profile.

Blood units: whole blood is kept ${r.shelfLifeDays} days; staff get an alert ${r.expiryAlertDays} days before expiry, and expired units leave stock automatically. Requests are filled from compatible units with the earliest expiry first.

Red-cell compatibility (recipient can receive from): ${compatibilityText()}. O- is the universal donor, AB+ the universal recipient.

Roles: ${Object.values(ROLE_LABELS).join(', ')}. Donors, Patients / Attendants and Hospital Staff register themselves at /register and are signed in straight away; the System Administrator creates staff accounts.

Request workflow: Patient or Hospital Staff submit a request (Critical, Urgent or Normal) -> blood bank staff approve or reject it -> staff issue compatible units -> status becomes Fulfilled. If stock is short, staff can alert matching eligible donors by email/SMS and donors accept or decline.

Backups: the System Administrator's Backups page; the app backs up the database automatically every day and keeps backups for the number of days set in Settings.

Screens:
${screens}`;
}
