/**
 * FR-03 donor profile form, shared by the donor ("My donor profile") and
 * by blood bank staff. Validates with the same schema as the API and shows
 * server errors next to each field.
 */
import { useState, type FormEvent } from 'react';
import { BLOOD_GROUPS, donorProfileSchema, GENDERS, localToday, type DonorProfileInput } from '@bbms/shared';
import { Alert, Button, SelectField, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import type { Donor } from './types';

type Values = Record<keyof DonorProfileInput, string>;

const empty: Values = {
  fullName: '',
  phone: '',
  gender: '',
  dateOfBirth: '',
  weightKg: '',
  bloodGroup: '',
  address: '',
  city: '',
  lastDonationDate: '',
};

export function initialValues(donor?: Donor | null, defaults?: { fullName?: string; phone?: string | null }): Values {
  if (!donor) return { ...empty, fullName: defaults?.fullName ?? '', phone: defaults?.phone ?? '' };
  return {
    fullName: donor.fullName,
    phone: donor.phone,
    gender: donor.gender,
    dateOfBirth: donor.dateOfBirth,
    weightKg: String(donor.weightKg),
    bloodGroup: donor.bloodGroup,
    address: donor.address,
    city: donor.city,
    lastDonationDate: donor.lastDonationDate ?? '',
  };
}

export function DonorProfileForm({
  initial,
  submitLabel,
  onSubmit,
  lastDonationEditable,
  lastDonationHint,
  bloodGroupLocked,
}: {
  initial: Values;
  submitLabel: string;
  onSubmit: (data: DonorProfileInput) => Promise<void>;
  lastDonationEditable: boolean;
  lastDonationHint?: string;
  bloodGroupLocked?: boolean;
}) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof Values) => (e: { target: { value: string } }) => setValues({ ...values, [key]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const { data, errors: fieldErrors } = validate(donorProfileSchema, {
      ...values,
      weightKg: values.weightKg === '' ? undefined : values.weightKg,
      gender: values.gender || undefined,
      bloodGroup: values.bloodGroup || undefined,
      lastDonationDate: lastDonationEditable ? values.lastDonationDate || null : initial.lastDonationDate || null,
    });
    setErrors(fieldErrors);
    if (!data) return;
    setBusy(true);
    try {
      await onSubmit(data);
      setMessage({ tone: 'success', text: 'Profile saved.' });
    } catch (err) {
      const { fields, message: text } = fromApiError(err);
      setErrors(fields);
      setMessage({ tone: 'error', text });
    } finally {
      setBusy(false);
    }
  }

  const today = localToday();
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Full name" value={values.fullName} onChange={set('fullName')} error={errors.fullName} autoComplete="name" required />
        <TextField label="Phone" type="tel" value={values.phone} onChange={set('phone')} error={errors.phone} autoComplete="tel" required />
        <SelectField label="Gender" value={values.gender} onChange={set('gender')} error={errors.gender} required>
          <option value="">Choose</option>
          {GENDERS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Date of birth"
          type="date"
          max={today}
          value={values.dateOfBirth}
          onChange={set('dateOfBirth')}
          error={errors.dateOfBirth}
          hint="Your age is worked out from this date"
          required
        />
        <TextField
          label="Weight (kg)"
          type="number"
          inputMode="decimal"
          min={30}
          max={250}
          step="0.1"
          value={values.weightKg}
          onChange={set('weightKg')}
          error={errors.weightKg}
          required
        />
        <SelectField
          label="Blood group"
          value={values.bloodGroup}
          onChange={set('bloodGroup')}
          error={errors.bloodGroup}
          disabled={bloodGroupLocked}
          hint={bloodGroupLocked ? 'Verified at a donation. Ask blood bank staff to change it.' : undefined}
          required
        >
          <option value="">Choose</option>
          {BLOOD_GROUPS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </SelectField>
        <TextField label="Address" value={values.address} onChange={set('address')} error={errors.address} autoComplete="street-address" required />
        <TextField label="City" value={values.city} onChange={set('city')} error={errors.city} autoComplete="address-level2" required />
        {lastDonationEditable && (
          <TextField
            label="Last donation date (if you donated before)"
            type="date"
            max={today}
            value={values.lastDonationDate}
            onChange={set('lastDonationDate')}
            error={errors.lastDonationDate}
            hint={lastDonationHint ?? 'Leave empty if you have never donated'}
          />
        )}
      </div>
      <Button type="submit" loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}
