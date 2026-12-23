/**
 * Donor self-service (FR-03, FR-04): complete or update the donor profile
 * and see eligibility with the next eligible date.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DonorProfileInput } from '@bbms/shared';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Card, PageHeader, Spinner } from '../../components/ui';
import { fromApiError } from '../../lib/forms';
import { DonorProfileForm, initialValues } from './DonorProfileForm';
import { EligibilityPanel } from './EligibilityPanel';
import { formatDate, type DonorDetail } from './types';
import { MY_DONOR_KEY, useMyDonor } from './useMyDonor';

export function MyDonorProfilePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const query = useMyDonor();
  const donor = query.data;

  const check = useMutation({
    mutationFn: () => api.post<{ data: DonorDetail }>('/donors/me/eligibility-check'),
    onSuccess: (res) => queryClient.setQueryData(MY_DONOR_KEY, res.data),
  });

  async function save(data: DonorProfileInput) {
    const res = donor
      ? await api.put<{ data: DonorDetail }>('/donors/me', data)
      : await api.post<{ data: DonorDetail }>('/donors/me', data);
    queryClient.setQueryData(MY_DONOR_KEY, res.data);
    await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
  }

  if (query.isLoading) return <Spinner />;
  if (query.isError) return <Alert tone="error">{(query.error as Error).message}</Alert>;

  if (!donor) {
    return (
      <>
        <PageHeader title="Complete your donor profile" description="We need a few details to check whether you can donate blood." />
        <Card title="Donor details">
          <DonorProfileForm
            initial={initialValues(null, { fullName: user?.fullName, phone: user?.phone })}
            submitLabel="Save and check eligibility"
            onSubmit={save}
            lastDonationEditable
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="My donor profile"
        description="Keep your details up to date. Eligibility is re-checked whenever they change."
        actions={
          <div className="flex items-center gap-2">
            <Badge tone="blue">Donor ID {donor.donorCode}</Badge>
            <Badge tone="red">{donor.bloodGroup}</Badge>
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
          <EligibilityPanel donor={donor} onCheck={() => check.mutate()} checking={check.isPending} audience="donor" />
          {check.isError && <Alert tone="error">{fromApiError(check.error).message}</Alert>}
          <Card title="Donation record">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Last donation</dt>
                <dd className="font-medium text-slate-900">
                  {donor.lastDonationDate ? formatDate(donor.lastDonationDate) : 'None recorded'}
                  {donor.lastDonationDate && !donor.lastDonationConfirmed && <span className="ml-1 text-xs text-slate-500">(not yet confirmed)</span>}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Donations recorded here</dt>
                <dd className="font-medium text-slate-900">{donor.donationCount}</dd>
              </div>
            </dl>
          </Card>
        </div>
        <Card title="Profile" className="lg:col-span-3">
          <DonorProfileForm
            key={donor.id}
            initial={initialValues(donor)}
            submitLabel="Save changes"
            onSubmit={save}
            lastDonationEditable={!donor.lastDonationConfirmed}
            bloodGroupLocked={donor.donationCount > 0}
          />
        </Card>
      </div>
    </>
  );
}
