/** Donor dashboard banner: prompts to complete the profile, or shows eligibility at a glance (FR-04). */
import { Link } from 'react-router-dom';
import { ShieldCheck, ShieldX } from 'lucide-react';
import { Alert, Badge } from '../../components/ui';
import { formatDate } from './types';
import { useMyDonor } from './useMyDonor';

export function DonorSummary() {
  const { data: donor, isLoading, isError } = useMyDonor();
  if (isLoading || isError) return null;
  if (!donor) {
    return (
      <Alert tone="warning" className="mb-6">
        Your donor profile is not complete yet.{' '}
        <Link to="/app/donor/profile" className="font-semibold underline">
          Complete your profile
        </Link>{' '}
        to see whether you can donate.
      </Alert>
    );
  }
  const e = donor.eligibility;
  return (
    <div
      className={`mb-6 flex animate-fade-up flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 shadow-sm ${
        e.eligible ? 'border-ok-600/30 bg-gradient-to-r from-ok-50 to-white' : 'border-red-200 bg-gradient-to-r from-red-50 to-white'
      }`}
    >
      <div className="flex items-center gap-4">
        <span className={`relative flex h-14 w-14 items-center justify-center rounded-2xl ${e.eligible ? 'bg-ok-600' : 'bg-red-600'} text-white shadow-lg`} aria-hidden="true">
          {e.eligible && <span className="absolute inset-0 animate-ping-slow rounded-2xl bg-ok-600/40" />}
          {e.eligible ? <ShieldCheck className="relative h-7 w-7" /> : <ShieldX className="relative h-7 w-7" />}
        </span>
        <div>
          <p className="font-semibold text-slate-900">{e.eligible ? 'You are eligible to donate today' : 'You are not eligible to donate right now'}</p>
          <p className="text-sm text-slate-600">
            {e.eligible ? 'Thank you for being a donor.' : e.nextEligibleDate ? `Next eligible date: ${formatDate(e.nextEligibleDate)}` : e.reasons[0]}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Badge tone="blue">{donor.donorCode}</Badge>
        <Badge tone="red">{donor.bloodGroup}</Badge>
        <Link to="/app/donor/profile" className="text-sm font-medium text-brand-700 hover:underline">
          View details
        </Link>
      </div>
    </div>
  );
}
