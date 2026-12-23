import { Badge } from '../../components/ui';
import type { AlertResponse, DeliveryStatus } from './types';

export function ResponseBadge({ response }: { response: AlertResponse }) {
  const tone = response === 'Accepted' ? 'green' : response === 'Declined' ? 'gray' : 'amber';
  return <Badge tone={tone}>{response === 'Pending' ? 'No answer yet' : response}</Badge>;
}

export function DeliveryBadge({ status }: { status: DeliveryStatus }) {
  const tone = status === 'Sent' ? 'green' : status === 'Failed' ? 'red' : 'blue';
  return <Badge tone={tone}>{status}</Badge>;
}
