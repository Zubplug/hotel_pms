'use client';

import { useQuery } from '@tanstack/react-query';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

/** Resolves the property-scoped room access workflow for Front Desk screens. */
export function useGuestAccessMode(propertyId?: string | null) {
  const { provider } = useLodgeCoreProvider();
  const query = useQuery({
    queryKey: ['properties', 'guest-access-mode'],
    queryFn: () => provider.properties.list(),
    enabled: Boolean(propertyId),
    staleTime: 60_000,
  });
  const payload = query.data?.data || query.data || [];
  const property = Array.isArray(payload) ? payload.find((item: any) => item?.id === propertyId) : null;
  return { isManualKeyMode: property?.keyAccessMode === 'MANUAL_KEY', isAccessModeLoading: query.isLoading };
}
