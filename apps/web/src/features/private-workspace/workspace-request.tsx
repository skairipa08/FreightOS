'use client';

import { createContext, useContext } from 'react';
import { request } from './api-client';

export type WorkspaceRequest = typeof request;
const WorkspaceRequestContext = createContext<WorkspaceRequest>(request);
export const WorkspaceRequestProvider = WorkspaceRequestContext.Provider;
export function useWorkspaceRequest() {
  return useContext(WorkspaceRequestContext);
}
