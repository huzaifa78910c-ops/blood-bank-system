import type { EligibilityStatus } from '@bbms/shared';
import { Badge } from '../../components/ui';

export function EligibilityBadge({ status }: { status: EligibilityStatus }) {
  if (status === 'Eligible') return <Badge tone="green">Eligible</Badge>;
  if (status === 'Not Eligible') return <Badge tone="red">Not eligible</Badge>;
  return <Badge>Not checked</Badge>;
}
