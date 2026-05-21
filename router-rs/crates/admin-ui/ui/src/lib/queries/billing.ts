import { useQuery } from '@tanstack/react-query';

import { useAdminKey } from '@/hooks/use-admin-key';
import { ApiClientError, billingApi } from '@/lib/api/client';

export const billingKeys = {
  all: ['billing'] as const,
  ledger: (agent: string) => [...billingKeys.all, 'ledger', agent] as const,
};

export function useBillingLedger(agent: string) {
  const { key, openModal } = useAdminKey();
  return useQuery({
    queryKey: billingKeys.ledger(agent),
    queryFn: () => billingApi.ledger(key!, agent),
    enabled: !!key && !!agent,
    retry: (count, err) => {
      if (err instanceof ApiClientError && err.status === 401) {
        openModal();
        return false;
      }
      return count < 2;
    },
  });
}
