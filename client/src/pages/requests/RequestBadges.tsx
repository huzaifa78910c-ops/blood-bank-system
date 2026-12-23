import type { RequestStatus, Urgency } from '@bbms/shared';
import { Badge } from '../../components/ui';

const statusTone = { Pending: 'amber', Approved: 'blue', Fulfilled: 'green', Rejected: 'red' } as const;
const urgencyTone = { Critical: 'red', Urgent: 'amber', Normal: 'gray' } as const;

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <Badge tone={statusTone[status]}>{status}</Badge>;
}

export function UrgencyBadge({ urgency }: { urgency: Urgency }) {
  return <Badge tone={urgencyTone[urgency]}>{urgency}</Badge>;
}
