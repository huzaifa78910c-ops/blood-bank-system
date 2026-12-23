import type { UnitStatus } from '@bbms/shared';
import { Badge } from '../../components/ui';

const tones = { Available: 'green', Issued: 'blue', Expired: 'amber', Discarded: 'gray' } as const;

export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  return <Badge tone={tones[status]}>{status}</Badge>;
}

/** "in 3 days", "today", "2 days ago". */
export function expiryText(days: number): string {
  if (days === 0) return 'today';
  if (days > 0) return `in ${days} day${days === 1 ? '' : 's'}`;
  return `${-days} day${days === -1 ? '' : 's'} ago`;
}
