import { useWorkspaceRequest } from './workspace-request';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { marketListing } from '@freightos/contracts';
import type { z } from 'zod';
import { ApiError } from './api-client';
import type { OperationContext } from './operations-ui';

export type Listing = z.infer<typeof marketListing>;
export const marketKey = (userId: string, organizationId: string) => ['private', userId, 'marketplace', organizationId];

export function useMarketQuery<T>(context: OperationContext, path: string, schema: z.ZodType<T>, enabled = true, live = false) {
  const request = useWorkspaceRequest();
  return useQuery({ queryKey: [...marketKey(context.userId, context.organization.id), path], enabled,
    refetchInterval: live ? 15000 : false,
    queryFn: async ({ signal }) => {
      try {
        return await request('/marketplace' + path, schema, { signal, organizationId: context.organization.id });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) context.expire();
        throw error;
      }
    } });
}

export function useMarketWrite<T>(context: OperationContext, schema: z.ZodType<T>, complete?: (data: T) => void) {
  const request = useWorkspaceRequest();
  const client = useQueryClient();
  return useMutation({ mutationFn: ({ method, path, body }: { method: 'POST' | 'PATCH'; path: string; body: unknown }) =>
    request('/marketplace' + path, schema, { method, body, organizationId: context.organization.id }),
    onError: error => { if (error instanceof ApiError && error.status === 401) context.expire(); },
    onSuccess: async data => {
      await client.invalidateQueries({ queryKey: marketKey(context.userId, context.organization.id) });
      complete?.(data);
    } });
}
