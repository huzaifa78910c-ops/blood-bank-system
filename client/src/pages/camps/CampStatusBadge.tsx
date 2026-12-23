import { Badge } from '../../components/ui';
import type { CampStatus } from './types';

export function CampStatusBadge({ status }: { status: CampStatus }) {
  return <Badge tone={status === 'Planned' ? 'blue' : status === 'Completed' ? 'green' : 'gray'}>{status}</Badge>;
}
