import type { WorkspaceView } from '../private-workspace/workspace-presentation';

export const demoSections = {
  overview: 'overview', pilot: 'pilot', marketplace: 'market', listings: 'marketListings', bids: 'marketBids',
  jobs: 'marketJobs', shipments: 'marketJobs', freight: 'freight', fleet: 'fleet', drivers: 'drivers',
  trips: 'trips', planning: 'planning', finance: 'finance', cpie: 'cpie', messages: 'marketMessages',
  notifications: 'marketNotices', routes: 'routes', 'live-tracking': null, documents: 'documents', settings: 'overview',
} satisfies Record<string, WorkspaceView | null>;
export type DemoSection = keyof typeof demoSections;

export function demoHref(view: WorkspaceView) {
  return '/app/' + (Object.entries(demoSections).find(([, target]) => target === view)?.[0] ?? 'overview');
}
