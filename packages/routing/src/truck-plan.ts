import type { AdapterRouteLegInput, RoutingProviderAdapter } from './adapters/types';

type Profile = Omit<AdapterRouteLegInput, 'origin' | 'destination'>;
type Window = [number, number];
type Visit = { id: number; service: number; time_windows: Window[] };
type Stop = Visit & { location_index: number };
type Vehicle = { id: number; start_index: number; end_index: number; capacity: number[];
  skills: number[]; time_window: Window; breaks: Visit[] };
export type TruckProblem = {
  vehicles: Vehicle[];
  jobs: (Stop & { skills: number[] })[];
  shipments: { pickup: Stop; delivery: Stop; amount: number[]; skills: number[] }[];
};
export type Solver = (input: string) => Promise<string>;
type Step = { type: string; id?: number; location_index?: number; arrival: number };
type Answer = { routes: { vehicle: number; steps: Step[] }[]; unassigned: { id: number }[]; code: number };

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error('INVALID_TRUCK_PLAN');
}
const natural = (value: number) => Number.isSafeInteger(value) && value >= 0;

export async function truckMatrix(adapter: RoutingProviderAdapter, profile: Profile,
  points: AdapterRouteLegInput['origin'][], signal: AbortSignal) {
  requireValid(points.length >= 2 && points.length <= 8);
  const rows = [];
  let source: string | undefined;
  for (const [i,origin] of points.entries()) {
    const row = [];
    for (const [j,destination] of points.entries()) {
      signal.throwIfAborted();
      if (i === j) {
        row.push({ seconds: 0, meters: 0 });
        continue;
      }
      const leg = await adapter.calculateTruckLeg({ ...profile, origin, destination }, signal);
      const key = JSON.stringify([leg.providerId, leg.providerVersion, leg.dataSourceKind,
        leg.datasetId, leg.datasetVersion, leg.artifactSha256]);
      const route = leg.alternatives[0];
      if (!route || leg.providerId !== adapter.providerId || leg.providerId !== 'CUSTOM' ||
          leg.dataSourceKind !== 'LIVE_PROVIDER' || !leg.provenanceEvidence?.verified ||
          !leg.provenanceEvidence.trustAnchorVerified || !leg.datasetId || !leg.datasetVersion ||
          leg.datasetId !== leg.provenanceEvidence.datasetId || leg.datasetVersion !== leg.provenanceEvidence.datasetVersion ||
          !leg.artifactSha256 ||
          !/^[a-f0-9]{64}$/i.test(leg.artifactSha256) || (source && key !== source) ||
          !(route.drivingMinutes > 0 && route.distanceKm > 0) ||
          !natural(Math.ceil(route.drivingMinutes * 60)) || !natural(Math.round(route.distanceKm * 1000)) ||
          Math.round(route.distanceKm * 1000) < 1) throw new Error('UNAVAILABLE');
      source = key;
      row.push({ seconds: route.drivingMinutes * 60, meters: Math.round(route.distanceKm * 1000) });
    }
    rows.push(row);
  }
  return { rows, source, profile, toll: null };
}

// Times are relative seconds. Service starts after waiting, not on arrival.
// Replay against fractional road durations; never trust solver load or violation flags.
export async function proposeTruckPlan(problem: TruckProblem, matrix: Awaited<ReturnType<typeof truckMatrix>>, solve: Solver) {
  const { rows } = matrix;
  const visits = new Map<number, { stop: Visit; kind: string; skills: number[]; delta: number[]; pair?: number }>();
  const add = (stop: Visit, kind: string, skills: number[], delta: number[], pair?: number) => {
    requireValid(natural(stop.id) && !visits.has(stop.id) && natural(stop.service) &&
      stop.time_windows.length && stop.time_windows.every(([a,b]) => natural(a) && natural(b) && a <= b));
    visits.set(stop.id, { stop, kind, skills, delta, pair });
  };
  for (const j of problem.jobs) add(j,'job',j.skills,[]);
  for (const s of problem.shipments) {
    requireValid(s.amount.length && s.amount.every(natural));
    add(s.pickup,'pickup',s.skills,s.amount,s.delivery.id);
    add(s.delivery,'delivery',s.skills,s.amount.map(x => -x),s.pickup.id);
  }
  const fleet = new Map(problem.vehicles.map(v => [v.id,v]));
  requireValid(fleet.size && fleet.size === problem.vehicles.length);
  for (const v of fleet.values()) {
    requireValid(v.capacity.length && v.capacity.every(natural) && v.time_window.every(natural));
    for (const b of v.breaks) add(b,'break',[],[]);
  }
  const truck = { durations: rows.map(row => row.map(x => Math.ceil(x.seconds))),
    distances: rows.map(row => row.map(x => x.meters)) };
  const input = { ...problem, vehicles: problem.vehicles.map(v => ({...v,profile:'truck'})), matrices:{truck} };
  const result: Answer = JSON.parse(await solve(JSON.stringify(input)));
  requireValid(result.code === 0);
  const done = new Set<number>();
  const proposals = [];
  for (const route of result.routes) {
    const v = fleet.get(route.vehicle);
    requireValid(v && fleet.delete(v.id));
    const [start,...steps] = route.steps;
    const end = steps.pop();
    requireValid(start.type === 'start' && start.location_index === v.start_index && end?.type === 'end' &&
      end.location_index === v.end_index && natural(start.arrival) && start.arrival >= v.time_window[0]);
    let clock = start.arrival, last = v.start_index;
    const load = v.capacity.map(() => 0);
    const ids = new Set<number>();
    const timeline = [];
    for (const step of steps) {
      const item = visits.get(step.id!);
      requireValid(item && item.kind === step.type && !done.has(item.stop.id) &&
        item.skills.every(skill => v.skills.includes(skill)));
      const { stop, kind, delta } = item;
      if (kind === 'break') requireValid(v.breaks.includes(stop));
      else {
        const node = (stop as Stop).location_index;
        requireValid(step.location_index === node);
        clock += rows[last][node].seconds;
        last = node;
      }
      if (kind === 'delivery') requireValid(ids.has(item.pair!));
      requireValid(!delta.length || delta.length === load.length);
      delta.forEach((change,i) => {
        load[i] += change;
        requireValid(load[i] >= 0 && load[i] <= v.capacity[i]);
      });
      const time = Math.min(...stop.time_windows.map(([a,b]) => clock <= b ? Math.max(a,clock) : Infinity));
      requireValid(Number.isFinite(time));
      timeline.push({ id: stop.id, time, kind });
      clock = time + stop.service;
      ids.add(stop.id);
      done.add(stop.id);
    }
    clock += rows[last][v.end_index].seconds;
    requireValid(clock <= v.time_window[1] && v.breaks.every(b => ids.has(b.id)) && load.every(x => x === 0));
    proposals.push({ vehicle:v.id, start:start.arrival, timeline, finish:clock });
  }
  for (const { id } of result.unassigned) {
    const item = visits.get(id);
    requireValid(item && item.kind !== 'break' && !done.has(id));
    done.add(id);
  }
  for (const [id,item] of visits) {
    if (item.kind !== 'break') requireValid(done.has(id));
    if (item.pair !== undefined) requireValid(result.unassigned.some(x => x.id === id) ===
      result.unassigned.some(x => x.id === item.pair));
  }
  return { proposals, unassigned: result.unassigned.map(x => x.id), source:matrix.source, toll:null, advisoryOnly:true };
}
