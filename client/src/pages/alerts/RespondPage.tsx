/**
 * Public page opened from the link in an alert email or SMS (FR-11).
 * The donor can accept or decline without signing in; the link's token is
 * the only proof needed and is checked by the server.
 */
import { useSearchParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HeartHandshake } from 'lucide-react';
import { api, qs } from '../../api/client';
import { Alert, Badge, Button, Spinner } from '../../components/ui';
import { ResponseBadge } from './AlertBadges';
import type { AlertResponse } from './types';

interface TokenInfo {
  bloodGroup: string;
  message: string;
  donorFirstName: string;
  response: AlertResponse;
  sentAt: string;
}

export function RespondPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['respond', token],
    queryFn: async () => (await api.get<{ data: TokenInfo }>(`/donor-alerts/respond${qs({ token })}`)).data,
    enabled: token.length >= 20,
    retry: false,
  });
  const answer = useMutation({
    mutationFn: (response: 'Accepted' | 'Declined') => api.post<{ data: TokenInfo }>('/donor-alerts/respond', { token, response }),
    onSuccess: (res) => queryClient.setQueryData(['respond', token], res.data),
  });

  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-full bg-brand-50 p-2 text-brand-700">
            <HeartHandshake className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold text-slate-900">Blood donation request</h1>
        </div>
        {token.length < 20 && <Alert tone="error">This link is incomplete. Please open the full link from your email or SMS.</Alert>}
        {q.isLoading && <Spinner />}
        {q.isError && (
          <Alert tone="error">
            {(q.error as Error).message}{' '}
            <Link to="/login" className="font-medium underline">
              Sign in
            </Link>
          </Alert>
        )}
        {q.data && (
          <>
            <p className="text-sm text-slate-700">Dear {q.data.donorFirstName},</p>
            <p className="mt-2 text-sm text-slate-700">{q.data.message}</p>
            <p className="mt-3 text-sm">
              Blood group needed: <Badge tone="red">{q.data.bloodGroup}</Badge>
            </p>
            <div className="mt-4 text-sm">
              Your answer: <ResponseBadge response={q.data.response} />
            </div>
            {answer.isSuccess && (
              <Alert tone="success" className="mt-4">
                {q.data.response === 'Accepted' ? 'Thank you! The blood bank will contact you to arrange your visit.' : 'Thanks for letting us know.'}
              </Alert>
            )}
            {answer.isError && <Alert tone="error" className="mt-4">{(answer.error as Error).message}</Alert>}
            <div className="mt-6 flex gap-2">
              <Button loading={answer.isPending && answer.variables === 'Accepted'} disabled={q.data.response === 'Accepted'} onClick={() => answer.mutate('Accepted')}>
                I can donate
              </Button>
              <Button variant="secondary" loading={answer.isPending && answer.variables === 'Declined'} disabled={q.data.response === 'Declined'} onClick={() => answer.mutate('Declined')}>
                Not this time
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
