/**
 * Built-in answers used when no ANTHROPIC_API_KEY is set (or the AI service
 * cannot be reached). Matches the question against keywords and returns the
 * best answer, filled in with the blood bank's current settings.
 */
import { BLOOD_GROUPS, COMPATIBLE_DONORS, type BloodGroup, type RoleCode } from '@bbms/shared';
import { rules } from './chat.knowledge.js';

type Rules = Awaited<ReturnType<typeof rules>>;

interface Intent {
  id: string;
  keywords: string[];
  answer: (r: Rules, role: RoleCode | null, question: string) => string;
}

const signedIn = (role: RoleCode | null, ok: RoleCode[], text: string, otherwise: string) => (role && ok.includes(role) ? text : otherwise);

const INTENTS: Intent[] = [
  {
    id: 'eligibility',
    keywords: ['eligib', 'can i donate', 'who can donate', 'age', 'weight', 'requirement', 'criteria', 'allowed to donate', 'qualify'],
    answer: (r, role) =>
      `To donate blood here you need to be **${r.minAge} to ${r.maxAge} years old**, weigh **at least ${r.minWeight} kg**, and wait **${r.intervalDays} days** after your last whole-blood donation. A failed health screening pauses eligibility until staff clear it.\n\n` +
      signedIn(role, ['DONOR'], 'Your own status and next donation date are on [My donor profile](/app/donor/profile).', 'Register as a donor at [Register](/register) and the app checks this for you. Blood bank staff make the final decision at screening.'),
  },
  {
    id: 'next-donation',
    keywords: ['how often', 'next donation', 'again', 'interval', 'how long wait', 'gap between', 'when can i donate'],
    answer: (r, role) =>
      `You can give whole blood again **${r.intervalDays} days** after your last donation. ` +
      signedIn(role, ['DONOR'], 'Your exact next eligible date is on [My donor profile](/app/donor/profile).', 'After you register as a donor, your next eligible date is shown on your donor profile.'),
  },
  {
    id: 'register',
    keywords: ['register', 'sign up', 'signup', 'create account', 'become a donor', 'join', 'new account'],
    answer: () =>
      'Go to [Register](/register), choose **Donor**, **Patient / Attendant** or **Hospital Staff**, and fill in the form. You are signed in straight away. Donors then complete **My donor profile** so eligibility can be checked.',
  },
  {
    id: 'contact',
    keywords: ['contact', 'phone number', 'call', 'address', 'location', 'where are you', 'opening hours', 'timing', 'email you'],
    answer: () => 'Our phone, emergency number, email, address and opening hours are on the [Contact page](/contact). You can also send us a message there.',
  },
  {
    id: 'login',
    keywords: ['login', 'log in', 'sign in', 'password', 'locked', 'cannot access', "can't access", 'forgot'],
    answer: () =>
      'Sign in at [Sign in](/login) with your username or email. After 5 wrong passwords the account is locked for 15 minutes. If you forgot your password, ask the System Administrator to set a new one.',
  },
  {
    id: 'request',
    keywords: ['request blood', 'need blood', 'blood request', 'submit request', 'urgent', 'emergency', 'patient needs', 'require blood'],
    answer: (_r, role) =>
      'If this is an emergency, contact the hospital or emergency services right away.\n\n' +
      signedIn(
        role,
        ['PATIENT', 'HOSPITAL_STAFF'],
        'Open [Request blood](/app/request-blood), enter the patient name, hospital, blood group, units, urgency and required date, and submit. Track it on [My requests](/app/requests).',
        'Patients, attendants and hospital staff can request blood after they [register](/register) and sign in, using **Request blood**. Blood bank staff then approve it and issue compatible units.',
      ),
  },
  {
    id: 'status',
    keywords: ['status', 'track', 'pending', 'approved', 'rejected', 'fulfilled', 'my request'],
    answer: (_r, role) =>
      'A request moves **Pending → Approved → Fulfilled** (or **Rejected** with a reason). ' +
      signedIn(role, ['PATIENT', 'HOSPITAL_STAFF', 'BB_STAFF', 'BB_ADMIN'], 'See it on [My requests](/app/requests); you also get a notification when it changes.', 'Sign in and open **My requests** to see yours.'),
  },
  {
    id: 'availability',
    keywords: ['available', 'availability', 'in stock', 'stock', 'units left', 'how many units'],
    answer: (_r, role) =>
      role
        ? 'Open [Search availability](/app/availability) and pick a blood group to see how many compatible units are in stock right now.'
        : 'Stock levels are shown to signed-in users on **Search availability**. [Sign in](/login) or [register](/register) first.',
  },
  {
    id: 'compatibility',
    keywords: ['compatib', 'universal', 'receive from', 'donate to', 'which blood', 'match', ...BLOOD_GROUPS.map((g) => g.toLowerCase())],
    answer: (_r, _role, q) => {
      const group = BLOOD_GROUPS.find((g) => new RegExp(`(^|[^a-z])${g.replace('+', '\\+')}(?![a-z0-9])`, 'i').test(q)) as BloodGroup | undefined;
      if (group) {
        const canGiveTo = BLOOD_GROUPS.filter((r) => COMPATIBLE_DONORS[r].includes(group));
        return `**${group}** can receive red cells from **${COMPATIBLE_DONORS[group].join(', ')}**, and can donate to **${canGiveTo.join(', ')}**.`;
      }
      return '**O-** is the universal donor and **AB+** the universal recipient. The full chart is on the [Home page](/). Ask me about a group, for example "Who can give to A+?"';
    },
  },
  {
    id: 'history',
    keywords: ['history', 'my donations', 'when did i donate', 'past donation', 'record of', 'received blood'],
    answer: (_r, role) =>
      signedIn(
        role,
        ['DONOR'],
        'Your donations are listed on [My donations](/app/donor/donations), with the date, place and screening result of each one.',
        signedIn(role, ['PATIENT'], 'Your requests and the units you received are on [My requests](/app/requests). Open a request to see the units issued for it.', 'Donors see their donation history and patients their requests after signing in.'),
      ),
  },
  {
    id: 'prepare',
    keywords: ['prepare', 'before donating', 'eat', 'drink', 'after donating', 'tips', 'what to bring', 'safe', 'hurt', 'pain', 'side effect'],
    answer: () =>
      'Before donating: sleep well, eat a light meal, drink plenty of water and bring ID. Donating takes about 10 minutes and is safe; a new sterile needle is used every time. Afterwards rest for 10–15 minutes, drink fluids and avoid heavy exercise for the day. If you feel unwell, tell the staff.',
  },
  {
    id: 'alerts',
    keywords: ['alert', 'notification', 'sms', 'message from blood bank', 'accept', 'decline'],
    answer: (_r, role) =>
      signedIn(
        role,
        ['DONOR'],
        'When blood is short, the blood bank may email or text you. Answer on [Donation requests](/app/donor/alerts) or with the link in the message.',
        signedIn(role, ['BB_STAFF', 'BB_ADMIN'], 'Use [Donor alerts](/app/donor-alerts) to find matching eligible donors and send email/SMS alerts, then see who accepted.', 'Registered donors can get email or SMS alerts when their blood group is needed.'),
      ),
  },
  {
    id: 'camps',
    keywords: ['camp', 'drive', 'event'],
    answer: (_r, role) =>
      signedIn(role, ['BB_STAFF', 'BB_ADMIN'], 'Donation camps are on [Donation camps](/app/camps); the Blood Bank Administrator plans them from shortage data.', 'The blood bank plans donation camps in cities with shortages. Registered donors may be invited by alert.'),
  },
  {
    id: 'backup',
    keywords: ['backup', 'restore', 'back up'],
    answer: (_r, role) =>
      signedIn(role, ['SYS_ADMIN'], 'Open [Backups](/app/admin/backups). The app backs up automatically every day; you can also take a backup now, check it, download it or restore it.', 'Backups are managed by the System Administrator.'),
  },
];

const HELP =
  'I can help with **donor eligibility**, **registering**, **requesting blood**, **request status**, **blood group compatibility**, **your history** and finding your way around the app. Try: "Can I donate blood?" or "How do I request blood?"';

const normalise = (s: string) => s.toLowerCase().replace(/\s+/g, ' ');
/** Short plain words ("age", "o+") must match a whole word, so "page" is not "age". */
const matches = (q: string, k: string) => (k.length <= 3 && /^[a-z]+$/.test(k) ? new RegExp(`\\b${k}\\b`).test(q) : q.includes(k));

export async function faqAnswer(question: string, role: RoleCode | null): Promise<string> {
  const q = normalise(question);
  if (/^(hi|hello|hey|salam|assalam|aoa|good (morning|afternoon|evening))\b/.test(q) && q.length < 30) {
    return `Hello! ${HELP}`;
  }
  let best: { intent: Intent; score: number } | null = null;
  for (const intent of INTENTS) {
    const score = intent.keywords.reduce((s, k) => (matches(q, k) ? s + k.length : s), 0);
    if (score > 0 && (!best || score > best.score)) best = { intent, score };
  }
  if (!best) return `I'm not sure about that one. ${HELP}`;
  return best.intent.answer(await rules(), role, question);
}
