/**
 * FR-04 / UC-02 donor eligibility rules, as one pure function.
 *
 * Rules (values come from system settings, defaults from the SRS):
 *   1. Age between min and max years, inclusive (18-60).
 *   2. Weight at least the minimum (50 kg).
 *   3. At least N days since the last whole-blood donation (90).
 *   4. No failed screening (donor not flagged).
 *
 * Dates are plain 'YYYY-MM-DD' strings and all arithmetic is done in UTC, so
 * the result never shifts with the server's or browser's time zone.
 *
 * The next eligible date is the earliest day on which every rule passes:
 *   - under age: the day the donor reaches the minimum age;
 *   - too soon after a donation: last donation + interval;
 *   - over age, under weight or flagged: no date can be predicted (null),
 *     because the donor's data or an administrator must change first.
 */

export interface EligibilityRules {
  minAge: number;
  maxAge: number;
  minWeightKg: number;
  minIntervalDays: number;
}

export interface EligibilityInput {
  dateOfBirth: string;
  weightKg: number;
  lastDonationDate: string | null;
  screeningFlagged: boolean;
}

export type EligibilityRule = 'age' | 'weight' | 'interval' | 'screening';

export interface EligibilityCheck {
  rule: EligibilityRule;
  label: string;
  passed: boolean;
  detail: string;
}

export interface EligibilityResult {
  status: 'Eligible' | 'Not Eligible';
  eligible: boolean;
  age: number;
  checks: EligibilityCheck[];
  /** One sentence per failed rule (empty when eligible). */
  reasons: string[];
  /** Today when eligible; the earliest future date when known; otherwise null. */
  nextEligibleDate: string | null;
  checkedOn: string;
}

const DAY_MS = 86_400_000;

function parse(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return format(new Date(parse(date).getTime() + days * DAY_MS));
}

/** Adds whole years. 29 Feb plus one year is 1 Mar, as in most birthday rules. */
export function addYears(date: string, years: number): string {
  const d = parse(date);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return format(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / DAY_MS);
}

/** Age in completed years on a given day. */
export function ageOn(dateOfBirth: string, on: string): number {
  const b = parse(dateOfBirth);
  const t = parse(on);
  let age = t.getUTCFullYear() - b.getUTCFullYear();
  const beforeBirthday =
    t.getUTCMonth() < b.getUTCMonth() || (t.getUTCMonth() === b.getUTCMonth() && t.getUTCDate() < b.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/** Today's date in local time as 'YYYY-MM-DD'. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function evaluateEligibility(input: EligibilityInput, rules: EligibilityRules, today: string): EligibilityResult {
  const age = ageOn(input.dateOfBirth, today);
  const checks: EligibilityCheck[] = [];
  const reasons: string[] = [];
  /** Dates on which a failing rule will start to pass; null = cannot be predicted. */
  const unblockDates: (string | null)[] = [];

  // 1. Age
  if (age < rules.minAge) {
    const date = addYears(input.dateOfBirth, rules.minAge);
    checks.push({ rule: 'age', label: 'Age', passed: false, detail: `${age} years (minimum ${rules.minAge})` });
    reasons.push(`Donor is under ${rules.minAge} years old.`);
    unblockDates.push(date);
  } else if (age > rules.maxAge) {
    checks.push({ rule: 'age', label: 'Age', passed: false, detail: `${age} years (maximum ${rules.maxAge})` });
    reasons.push(`Donor is over the maximum donor age of ${rules.maxAge} years.`);
    unblockDates.push(null);
  } else {
    checks.push({ rule: 'age', label: 'Age', passed: true, detail: `${age} years (${rules.minAge}-${rules.maxAge} allowed)` });
  }

  // 2. Weight
  if (input.weightKg < rules.minWeightKg) {
    checks.push({ rule: 'weight', label: 'Weight', passed: false, detail: `${input.weightKg} kg (minimum ${rules.minWeightKg} kg)` });
    reasons.push(`Weight is below ${rules.minWeightKg} kg.`);
    unblockDates.push(null);
  } else {
    checks.push({ rule: 'weight', label: 'Weight', passed: true, detail: `${input.weightKg} kg (minimum ${rules.minWeightKg} kg)` });
  }

  // 3. Interval since last donation
  if (input.lastDonationDate) {
    const days = daysBetween(input.lastDonationDate, today);
    if (days < rules.minIntervalDays) {
      const date = addDays(input.lastDonationDate, rules.minIntervalDays);
      checks.push({
        rule: 'interval',
        label: 'Time since last donation',
        passed: false,
        detail: `${Math.max(days, 0)} days (minimum ${rules.minIntervalDays} days)`,
      });
      reasons.push(`Less than ${rules.minIntervalDays} days since the last donation.`);
      unblockDates.push(date);
    } else {
      checks.push({
        rule: 'interval',
        label: 'Time since last donation',
        passed: true,
        detail: `${days} days (minimum ${rules.minIntervalDays} days)`,
      });
    }
  } else {
    checks.push({ rule: 'interval', label: 'Time since last donation', passed: true, detail: 'No previous donation recorded' });
  }

  // 4. Screening
  if (input.screeningFlagged) {
    checks.push({ rule: 'screening', label: 'Screening', passed: false, detail: 'A previous donation failed screening' });
    reasons.push('A previous donation failed screening. A Blood Bank Administrator must review and clear the flag.');
    unblockDates.push(null);
  } else {
    checks.push({ rule: 'screening', label: 'Screening', passed: true, detail: 'No failed screening' });
  }

  const eligible = reasons.length === 0;
  let nextEligibleDate: string | null = today;
  if (!eligible) {
    if (unblockDates.some((d) => d === null)) {
      nextEligibleDate = null;
    } else {
      nextEligibleDate = (unblockDates as string[]).reduce((a, b) => (a > b ? a : b));
      // Waiting would push the donor past the maximum age: never eligible again.
      if (ageOn(input.dateOfBirth, nextEligibleDate) > rules.maxAge) nextEligibleDate = null;
    }
  }

  return {
    status: eligible ? 'Eligible' : 'Not Eligible',
    eligible,
    age,
    checks,
    reasons,
    nextEligibleDate,
    checkedOn: today,
  };
}
