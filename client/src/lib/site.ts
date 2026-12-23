/**
 * Organisation details for the public website (name, phone, address, hours)
 * and the live donor rules, from GET /api/site. The System Administrator
 * edits them on Settings. Until the first answer arrives the defaults are used,
 * so the header and footer never flash empty.
 */
import { useQuery } from '@tanstack/react-query';
import { DEFAULT_SITE_INFO, DEFAULT_SETTINGS, type SiteInfo } from '@bbms/shared';
import { apiGet } from '../api/client';

export const SITE_KEY = ['site'];

export const FALLBACK_SITE: SiteInfo = {
  orgName: DEFAULT_SITE_INFO.site_org_name,
  tagline: DEFAULT_SITE_INFO.site_tagline,
  phone: DEFAULT_SITE_INFO.site_phone,
  emergencyPhone: DEFAULT_SITE_INFO.site_emergency_phone,
  email: DEFAULT_SITE_INFO.site_email,
  address: DEFAULT_SITE_INFO.site_address,
  hours: DEFAULT_SITE_INFO.site_hours,
  rules: {
    minAge: Number(DEFAULT_SETTINGS.min_donor_age),
    maxAge: Number(DEFAULT_SETTINGS.max_donor_age),
    minWeightKg: Number(DEFAULT_SETTINGS.min_donor_weight_kg),
    intervalDays: Number(DEFAULT_SETTINGS.min_donation_interval_days),
  },
};

export function useSite(): SiteInfo {
  const { data } = useQuery({
    queryKey: SITE_KEY,
    queryFn: () => apiGet<{ data: SiteInfo }>('/site'),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return data?.data?.rules ? data.data : FALLBACK_SITE;
}

/** "0300-0000000" -> "tel:03000000000" */
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
