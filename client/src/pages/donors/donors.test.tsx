/** M2 client tests: donor profile form validation and the eligibility panel. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { evaluateEligibility, localToday } from '@bbms/shared';
import { DonorProfileForm, initialValues } from './DonorProfileForm';
import { EligibilityPanel } from './EligibilityPanel';
import type { DonorDetail } from './types';

describe('DonorProfileForm', () => {
  it('shows an inline error for every missing required field and does not submit', async () => {
    const onSubmit = vi.fn();
    render(<DonorProfileForm initial={initialValues(null)} submitLabel="Save" onSubmit={onSubmit} lastDonationEditable />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText('Choose a gender')).toBeInTheDocument());
    expect(screen.getByText('Choose a blood group')).toBeInTheDocument();
    expect(screen.getByText('Enter your address')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits valid data with the weight as a number', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <DonorProfileForm
        initial={{
          fullName: 'Ali Raza',
          phone: '03001234567',
          gender: 'Male',
          dateOfBirth: '1990-01-15',
          weightKg: '72.5',
          bloodGroup: 'B+',
          address: '5 Canal Road',
          city: 'Lahore',
          lastDonationDate: '',
        }}
        submitLabel="Save"
        onSubmit={onSubmit}
        lastDonationEditable
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ weightKg: 72.5, bloodGroup: 'B+', lastDonationDate: null });
    expect(await screen.findByText('Profile saved.')).toBeInTheDocument();
  });
});

describe('EligibilityPanel', () => {
  const base = { eligibilityCheckedAt: null } as unknown as DonorDetail;
  const rules = { minAge: 18, maxAge: 60, minWeightKg: 50, minIntervalDays: 90 };

  it('shows Not eligible with the reason and the next eligible date', () => {
    const today = localToday();
    const result = evaluateEligibility({ dateOfBirth: '1990-01-01', weightKg: 70, lastDonationDate: today, screeningFlagged: false }, rules, today);
    render(
      <EligibilityPanel
        donor={{ ...base, eligibility: { ...result, needsLastDonationConfirmation: true } }}
        onCheck={() => {}}
        checking={false}
        audience="staff"
      />,
    );
    expect(screen.getByText('Not eligible to donate')).toBeInTheDocument();
    expect(screen.getByText(/Next eligible date:/)).toBeInTheDocument();
    expect(screen.getByText(/Less than 90 days/)).toBeInTheDocument();
    expect(screen.getByText(/has not been confirmed by staff/)).toBeInTheDocument();
  });

  it('shows Eligible when all rules pass', () => {
    const result = evaluateEligibility({ dateOfBirth: '1990-01-01', weightKg: 70, lastDonationDate: null, screeningFlagged: false }, rules, localToday());
    render(
      <EligibilityPanel donor={{ ...base, eligibility: { ...result, needsLastDonationConfirmation: false } }} onCheck={() => {}} checking={false} audience="donor" />,
    );
    expect(screen.getByText('Eligible to donate')).toBeInTheDocument();
  });
});
