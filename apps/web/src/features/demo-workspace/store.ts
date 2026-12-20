import { demoManifest } from './manifest';
import { ZodError } from 'zod';
import { ApiError } from '../private-workspace/api-client';
import type { WorkspaceRequest } from '../private-workspace/workspace-request';
import { demoCompanies, initialDemo, type DemoRole, type DemoState } from './fixtures';
import { finance, seedDemoEstimate } from './finance';
import { demoDocuments } from './documents';
import { marketplace } from './marketplace';
import { matching } from './matching';
import { routing } from './routing';
import { operations, type DemoRequest } from './operations';

const key = 'freightos-sprint-075-demo-v1';

function seed() {
  const data = initialDemo();
  seedDemoEstimate(data);
  return data;
}

function read(): DemoState {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const data = JSON.parse(raw) as DemoState;
      if (['carrier', 'shipper'].includes(data.role) && typeof data.anchor === 'string' &&
        [data.vehicles, data.trips, data.listings, data.freight, data.estimates, data.entries, data.profiles,
          data.drivers, data.bids, data.bookings, data.templates, data.threads, data.notices].every(Array.isArray)) {
        return {
          ...seed(),
          ...data,
          quotes: data.quotes ?? [],
          bidEstimateLinks: data.bidEstimateLinks ?? {},
          documents: Array.isArray(data.documents) ? data.documents : seed().documents,
          requirementRules: Array.isArray(data.requirementRules) ? data.requirementRules : seed().requirementRules,
          retentionPolicies: Array.isArray(data.retentionPolicies) ? data.retentionPolicies : seed().retentionPolicies,
          extractions: Array.isArray(data.extractions) ? data.extractions : [],
          cmrs: Array.isArray(data.cmrs) ? data.cmrs : seed().cmrs,
          epods: Array.isArray(data.epods) ? data.epods : seed().epods,
          invoices: Array.isArray(data.invoices) ? data.invoices : seed().invoices,
          waitDisputes: Array.isArray(data.waitDisputes) ? data.waitDisputes : seed().waitDisputes,
          trackingLinks: Array.isArray(data.trackingLinks) ? data.trackingLinks : [],
        };
      }
    }
  } catch {}
  return seed();
}

export function openDemoStore(onStorageError: () => void) {
  let state = read();
  const persist = () => {
    try { sessionStorage.setItem(key, JSON.stringify(state)); }
    catch { onStorageError(); }
  };
  persist();
  const request: WorkspaceRequest = async (path, schema, options = {}) => {
    options.signal?.throwIfAborted();
    if (!schema || !path.startsWith('/') || path.startsWith('//') ||
      options.organizationId !== demoCompanies[state.role].id) throw new ApiError(403, 'Demo scope');
    const [pathname, search] = path.split('?');
    const [area, id, action, detail, entryId] = pathname.slice(1).split('/');
    // Validate the response before committing any writes. A failed operation leaves the demo snapshot intact.
    const next = options.method ? structuredClone(state) : state;
    const query = new URLSearchParams(search);
    const input: DemoRequest = { state: next, query, area, id, action, detail, entryId, organizationId: options.organizationId,
      body: options.body === undefined ? undefined : JSON.parse(JSON.stringify(options.body)),
      method: options.method, now: new Date().toISOString() };
    try {
      let result: unknown;
      if ((area === 'finance' && id === 'invoices') || area === 'documents' || area === 'cmr' || area === 'document-requirements' || area === 'wait-disputes' || area === 'tracking' || area === 'tracking-links' || (area === 'trips' && action === 'epod')) result = demoDocuments(input);
      else if (area === 'finance' || (area === 'marketplace' && id === 'listings' && detail === 'estimates')) result = finance(input);
      else if (area === 'manifests') result = demoManifest(input);
      else if (area === 'matching') result = matching(input);
      else if (area === 'routing') result = await routing(input);
      else if (area === 'marketplace') result = marketplace(input);
      else if (area === 'catalog' && !options.method) result = id === 'quality' ? {
        manufacturers: 0, families: 0, variants: 0, technical: 0, observations: 0, curves: 0, quarantined: 0,
        duplicates: 0, missingLicense: 0, coverage: null, lastImportedAt: null, version: null, evidence: { A: 0, B: 0, C: 0, U: 0 },
      } : id ? undefined : { items: [], total: 0 };
      else result = operations(input);
      if (result === undefined) throw new ApiError(404, 'Demo record unavailable');
      const parsed = schema.safeParse(result);
      if (!parsed.success) throw new ApiError(500, 'Demo response could not be validated');
      if (options.method) { state = next; persist(); }
      return parsed.data;
    } catch (error) {
      if (error instanceof ZodError) throw new ApiError(400, 'Demo input could not be validated');
      throw error;
    }
  };
  return {
    get role() { return state.role; },
    changeRole(role: DemoRole) { state.role = role; persist(); },
    reset() { state = seed(); persist(); },
    request,
  };
}
