import test from 'node:test';
import assert from 'node:assert/strict';
import { proposeTruckPlan, truckMatrix } from '../packages/routing/src/truck-plan.ts';
import { solve } from './vroom-private.mjs';

const seconds = [[0, 413.468, 1628.945, 786.305], [377.074, 0, 1653.124, 810.483], [1274.399, 1187.288, 0, 1450.083], [663.75, 652.468, 1327.12, 0]];
const meters = [[0, 6574, 15396, 16524], [6230, 0, 14087, 15215], [11706, 8047, 0, 14947], [13653, 12105, 6683, 0]];
const problem = {"vehicles": [{"id": 1, "profile": "truck", "start_index": 0, "end_index": 0, "capacity": [5], "time_window": [0, 24000], "breaks": [{"id": 8, "time_windows": [[1400, 3000]], "service": 900}], "skills": [7]}], "shipments": [{"amount": [4], "pickup": {"id": 11, "location_index": 1, "service": 180, "time_windows": [[500, 1800]]}, "delivery": {"id": 12, "location_index": 2, "time_windows": [[2000, 12000]], "service": 150}, "skills": [7]}], "jobs": [{"id": 13, "location_index": 3, "service": 30, "time_windows": [[5000, 17000]], "skills": [7]}]};
const map = {providerId:'CUSTOM', async calculateTruckLeg({origin:i,destination:j}) {
  return { providerId:'CUSTOM', dataSourceKind:'LIVE_PROVIDER', datasetId:'synthetic', datasetVersion:'1',
    provenanceEvidence:{verified:true,trustAnchorVerified:true,datasetId:'synthetic',datasetVersion:'1'}, artifactSha256:'a'.repeat(64),
    alternatives:[{ drivingMinutes:seconds[i][j]/60, distanceKm:meters[i][j]/1000 }] };
}};
const matrix = await truckMatrix(map,{},[0,1,2,3],new AbortController().signal);
test('directed truck legs and fail closed',async () => {
  assert.equal(matrix.rows[0][1].meters,6574);
  assert.equal(matrix.rows[1][0].meters,6230);
  assert.equal(matrix.toll,null);
  for (const patch of [{dataSourceKind:'UNAVAILABLE'}, {provenanceEvidence:{verified:false}}, {datasetId:'wrong'}]) {
    const invalid={...map,async calculateTruckLeg(input){return {...await map.calculateTruckLeg(input),...patch};}};
    await assert.rejects(truckMatrix(invalid,{},[0,1],new AbortController().signal),/UNAVAILABLE/);
  }
  await assert.rejects(truckMatrix(map,{},[1,1],new AbortController().signal),/UNAVAILABLE/);
});
test('replay fractional time against pinned VROOM',async () => {
  let answer;
  const plan = await proposeTruckPlan(problem,matrix,async input=>{
    assert.equal(JSON.parse(input).matrices.truck.durations[0][1],414);
    answer=await solve(input);
    return answer;
  });
  assert.equal(plan.proposals[0].timeline[0].time,1799.468);
  const late = JSON.parse(answer);
  late.routes[0].steps[0].arrival=1387;
  await assert.rejects(proposeTruckPlan(problem,matrix,async()=>JSON.stringify(late)));
  for(const mutate of [p=>p.vehicles[0].capacity=[3],p=>p.vehicles[0].skills=[]]){
    const p=structuredClone(problem);
    mutate(p);
    await assert.rejects(proposeTruckPlan(p,matrix,async()=>answer));
    const r=await proposeTruckPlan(p,matrix,solve);
    assert.ok([11,12].every(id=>r.unassigned.includes(id)));
  }
});
