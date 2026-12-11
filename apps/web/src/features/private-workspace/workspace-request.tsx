'use client';

import { createContext, useContext } from 'react';
import type { RequestTransport } from './api-client';

export type WorkspaceRequest = RequestTransport;
const WorkspaceRequestContext = createContext<WorkspaceRequest | null>(null);
export const WorkspaceRequestProvider = WorkspaceRequestContext.Provider;
export function useWorkspaceRequest() {
  const transport = useContext(WorkspaceRequestContext);
  if (!transport) throw new Error('Workspace transport is unavailable');
  return transport;
}
