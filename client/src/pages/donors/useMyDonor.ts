/** Loads the signed-in donor's profile; null when it is not completed yet. */
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../api/client';
import type { DonorDetail } from './types';

export const MY_DONOR_KEY = ['donors', 'me'];

export function useMyDonor() {
  return useQuery({
    queryKey: MY_DONOR_KEY,
    queryFn: async () => {
      try {
        return (await api.get<{ data: DonorDetail }>('/donors/me')).data;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'PROFILE_REQUIRED') return null;
        throw err;
      }
    },
  });
}
