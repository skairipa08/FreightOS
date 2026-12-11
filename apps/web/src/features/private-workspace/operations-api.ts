import { driverPageSchema, freightPageSchema, tripContextSchema, tripPageSchema, vehiclePageSchema } from '@freightos/contracts';
import { useWorkspaceRequest } from './workspace-request';
import { operationKey, queryPath, type OperationContext } from './operations-ui';

type Filters = Parameters<typeof queryPath>[1];

export function useOperationsApi() {
  const request = useWorkspaceRequest();
  const tripContextOptions = ({ userId, organization }: OperationContext) => ({
    queryKey: [...operationKey(userId, organization.id), 'timeZone'],
    queryFn: ({ signal }: { signal: AbortSignal }) => request('/trips/context', tripContextSchema, { organizationId: organization.id, signal }),
  });

  const operationApi = {
  trips: (organizationId: string, filters: Filters, signal?: AbortSignal) =>
    request(queryPath('/trips', filters), tripPageSchema, { organizationId, signal }),
  vehicles: (organizationId: string, filters: Filters, signal?: AbortSignal) =>
    request(queryPath('/vehicles', filters), vehiclePageSchema, { organizationId, signal }),
  drivers: (organizationId: string, filters: Filters, signal?: AbortSignal) =>
    request(queryPath('/drivers', filters), driverPageSchema, { organizationId, signal }),
  freight: (organizationId: string, filters: Filters, signal?: AbortSignal) =>
    request(queryPath('/freight-listings', filters), freightPageSchema, { organizationId, signal }),
  };
  return { operationApi, tripContextOptions };
}
