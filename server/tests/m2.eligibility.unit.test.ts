/**
 * Milestone 2: unit tests for the FR-04 eligibility rules (pure function,
 * no database). Covers every rule, the boundaries and the next eligible date.
 */
import { describe, expect, it } from 'vitest';
import { addDays, addYears, ageOn, evaluateEligibility, type EligibilityInput } from '@bbms/shared';

const RULES = { minAge: 18, maxAge: 60, minWeightKg: 50, minIntervalDays: 90 };
const TODAY = '2026-12-11';
const ok: EligibilityInput = { dateOfBirth: '1995-05-20', weightKg: 70, lastDonationDate: null, screeningFlagged: false };
const run = (patch: Partial<EligibilityInput>) => evaluateEligibility({ ...ok, ...patch }, RULES, TODAY);

describe('date helpers', () => {
  it('computes age in completed years', () => {
    expect(ageOn('2008-12-11', TODAY)).toBe(18);
    expect(ageOn('2008-12-12', TODAY)).toBe(17);
    expect(ageOn('2000-02-29', '2018-02-28')).toBe(17);
    expect(ageOn('2000-02-29', '2018-03-01')).toBe(18);
  });
  it('adds days and years across month and leap boundaries', () => {
    expect(addDays('2026-11-30', 90)).toBe('2027-02-28');
    expect(addYears('2000-02-29', 18)).toBe('2018-03-01');
  });
});

describe('FR-04 eligibility rules', () => {
  it('a healthy adult with no donation history is eligible today', () => {
    const r = run({});
    expect(r.status).toBe('Eligible');
    expect(r.reasons).toEqual([]);
    expect(r.nextEligibleDate).toBe(TODAY);
    expect(r.checks.every((c) => c.passed)).toBe(true);
  });

  it('age boundaries: 18 today and 60 are eligible; 17 and 61 are not', () => {
    expect(run({ dateOfBirth: '2008-12-11' }).eligible).toBe(true);
    expect(run({ dateOfBirth: '1966-01-01' }).age).toBe(60);
    expect(run({ dateOfBirth: '1966-01-01' }).eligible).toBe(true);
    const young = run({ dateOfBirth: '2008-12-12' });
    expect(young.eligible).toBe(false);
    expect(young.nextEligibleDate).toBe('2026-12-12');
    const old = run({ dateOfBirth: '1965-12-11' });
    expect(old.age).toBe(61);
    expect(old.eligible).toBe(false);
    expect(old.nextEligibleDate).toBeNull();
  });

  it('weight boundary: 50 kg is eligible, 49.9 kg is not and has no predictable date', () => {
    expect(run({ weightKg: 50 }).eligible).toBe(true);
    const r = run({ weightKg: 49.9 });
    expect(r.eligible).toBe(false);
    expect(r.reasons[0]).toMatch(/below 50 kg/);
    expect(r.nextEligibleDate).toBeNull();
  });

  it('interval boundary: exactly 90 days is eligible, 89 days is not', () => {
    expect(run({ lastDonationDate: addDays(TODAY, -90) }).eligible).toBe(true);
    const r = run({ lastDonationDate: addDays(TODAY, -89) });
    expect(r.eligible).toBe(false);
    expect(r.nextEligibleDate).toBe(addDays(TODAY, 1));
  });

  it('a failed screening blocks the donor until cleared', () => {
    const r = run({ screeningFlagged: true });
    expect(r.eligible).toBe(false);
    expect(r.reasons[0]).toMatch(/failed screening/);
    expect(r.nextEligibleDate).toBeNull();
  });

  it('several reasons: the next date is the latest unblock date', () => {
    // Turns 18 in 10 days, but donated 30 days ago (eligible again in 60 days).
    const r = run({ dateOfBirth: addYears(addDays(TODAY, 10), -18), lastDonationDate: addDays(TODAY, -30) });
    expect(r.reasons).toHaveLength(2);
    expect(r.nextEligibleDate).toBe(addDays(TODAY, 60));
  });

  it('no date when the wait would take the donor past the maximum age', () => {
    // 60 now, turns 61 in 5 days, donated 10 days ago.
    const r = run({ dateOfBirth: addYears(addDays(TODAY, 5), -61), lastDonationDate: addDays(TODAY, -10) });
    expect(r.age).toBe(60);
    expect(r.eligible).toBe(false);
    expect(r.nextEligibleDate).toBeNull();
  });

  it('uses the configured rule values', () => {
    const r = evaluateEligibility({ ...ok, weightKg: 52 }, { ...RULES, minWeightKg: 55 }, TODAY);
    expect(r.eligible).toBe(false);
  });
});
