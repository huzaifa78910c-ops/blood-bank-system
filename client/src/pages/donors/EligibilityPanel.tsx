/**
 * FR-04 / UC-02 result: Eligible or Not Eligible, each rule with its value,
 * the reasons and the next eligible date. "Check eligibility" re-runs the
 * check on the server and saves it on the donor record.
 */
import { CheckCircle2, ShieldCheck, ShieldX, XCircle } from 'lucide-react';
import { Alert, Button, Card } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';
import { formatDate, type DonorDetail } from './types';

export function EligibilityPanel({
  donor,
  onCheck,
  checking,
  audience,
}: {
  donor: DonorDetail;
  onCheck: () => void;
  checking: boolean;
  audience: 'donor' | 'staff';
}) {
  const e = donor.eligibility;
  const today = e.checkedOn;
  return (
    <Card
      title="Eligibility"
      actions={
        <Button variant="secondary" onClick={onCheck} loading={checking}>
          Check eligibility
        </Button>
      }
    >
      <div
        className={`flex items-start gap-3 rounded-lg p-4 ${e.eligible ? 'bg-ok-50 text-ok-700' : 'bg-red-50 text-red-800'}`}
        data-testid="eligibility-status"
      >
        {e.eligible ? <ShieldCheck className="h-8 w-8 shrink-0" aria-hidden="true" /> : <ShieldX className="h-8 w-8 shrink-0" aria-hidden="true" />}
        <div>
          <p className="text-lg font-semibold">{e.eligible ? 'Eligible to donate' : 'Not eligible to donate'}</p>
          <p className="text-sm">
            {e.eligible
              ? 'All eligibility rules are met today.'
              : e.nextEligibleDate
                ? `Next eligible date: ${formatDate(e.nextEligibleDate)}`
                : 'No next eligible date can be given until the reason below is resolved.'}
          </p>
        </div>
      </div>

      {!e.eligible && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {e.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}

      <ul className="mt-4 divide-y divide-slate-100 text-sm">
        {e.checks.map((c) => (
          <li key={c.rule} className="flex items-center justify-between gap-3 py-2">
            <span className="flex items-center gap-2">
              {c.passed ? (
                <CheckCircle2 className="h-4 w-4 text-ok-600" aria-label="Passed" />
              ) : (
                <XCircle className="h-4 w-4 text-red-600" aria-label="Failed" />
              )}
              <span className="font-medium text-slate-800">{c.label}</span>
            </span>
            <span className="text-right text-slate-600">{c.detail}</span>
          </li>
        ))}
      </ul>

      {e.needsLastDonationConfirmation && (
        <Alert tone="warning" className="mt-4">
          {audience === 'staff'
            ? 'The last donation date has not been confirmed by staff. Please confirm it with the donor and record it below.'
            : 'Blood bank staff will confirm your last donation date at your next visit.'}
        </Alert>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Rules checked on {formatDate(today)}. Last saved check: {formatDateTime(donor.eligibilityCheckedAt)}.
      </p>
    </Card>
  );
}
