/** FR-11 (donor side): requests for blood sent to me; accept or decline. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';
import { ResponseBadge } from './AlertBadges';
import type { MyAlert } from './types';

export function MyAlertsPage() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['donor-alerts', 'mine'], queryFn: () => api.get<{ data: MyAlert[] }>('/donor-alerts/mine') });
  const answer = useMutation({
    mutationFn: ({ id, response }: { id: number; response: 'Accepted' | 'Declined' }) => api.post<{ data: MyAlert[] }>(`/donor-alerts/mine/${id}/respond`, { response }),
    onSuccess: (res) => queryClient.setQueryData(['donor-alerts', 'mine'], res),
  });

  return (
    <>
      <PageHeader title="Donation requests" description="The blood bank contacts you here when your blood group is needed. Let them know if you can come." />
      {answer.isError && <Alert tone="error" className="mb-4">{(answer.error as Error).message}</Alert>}
      {answer.isSuccess && (
        <Alert tone="success" className="mb-4">
          {answer.variables?.response === 'Accepted' ? 'Thank you! The blood bank will contact you to arrange your visit.' : 'Thanks for letting us know.'}
        </Alert>
      )}
      {q.isLoading && <Spinner />}
      {q.isError && <Alert tone="error">{(q.error as Error).message}</Alert>}
      {q.data && q.data.data.length === 0 && (
        <Card>
          <EmptyState title="No donation requests yet">
            When a patient urgently needs your blood group, the blood bank can ask you here (and by email or SMS). You can accept or decline.
          </EmptyState>
        </Card>
      )}
      <div className="space-y-4">
        {q.data?.data.map((a) => (
          <Card key={a.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Badge tone="red">{a.bloodGroup}</Badge>
                  <span className="text-xs text-slate-500">{formatDateTime(a.createdAt)}</span>
                </div>
                <p className="mt-2 text-sm text-slate-800">{a.message}</p>
              </div>
              <ResponseBadge response={a.response} />
            </div>
            <div className="mt-4 flex gap-2">
              <Button
                loading={answer.isPending && answer.variables?.id === a.id && answer.variables.response === 'Accepted'}
                disabled={a.response === 'Accepted'}
                onClick={() => answer.mutate({ id: a.id, response: 'Accepted' })}
              >
                I can donate
              </Button>
              <Button
                variant="secondary"
                loading={answer.isPending && answer.variables?.id === a.id && answer.variables.response === 'Declined'}
                disabled={a.response === 'Declined'}
                onClick={() => answer.mutate({ id: a.id, response: 'Declined' })}
              >
                Not this time
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
