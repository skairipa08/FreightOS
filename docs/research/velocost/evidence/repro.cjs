// Run from repo root with Node 24 and workspace dependencies. No provider calls.
// Read HEAD TypeScript in memory, using the existing synthetic finance and vehicle inputs.
const fs = require('node:fs');
const path = require('node:path');
const api = require('node:module').createRequire(path.resolve('apps/api/package.json'));
const ts = api('typescript');
const compile = text => ts.transpileModule(text, {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop:true}
}).outputText;
require.extensions['.ts'] = (mod,file) => mod._compile(compile(fs.readFileSync(file,'utf8')), file);
const Module = require('node:module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name,...args) {
  const match = /^@freightos\/(routing|contracts|cpie)$/.exec(name);
  return resolve.call(this, match ? path.resolve('packages',match[1],'src/index.ts') : name,...args);
};
const {mapTruckProfileToKgmClass} = api('@freightos/routing');
const fixture = fs.readFileSync('apps/api/test/routing.unit.test.ts','utf8').split("\ntest('Sprint 09")[0];
if (fixture.includes("await t.test")) throw Error('Check fixture boundaries');
const {baseAsset,baseFinance,makeEngine,ORG_ID} = new Function('require','exports',
  compile(fixture) + '\nreturn {baseAsset,baseFinance,makeEngine,ORG_ID}')(api,{});
const rows = [['status','case','payloadKg','result','legsKg','km','litres','economicScope','costEUR','kgmClass','reference','comparison','recommended','selected']];
const hgs = 'https://www.kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/HGS.aspx';
for (const [totalAxleCount,wheelbaseMm,expected,isMotorcycle=false] of [
  [2,3199,1],[2,3200,2],[3,null,3],[4,null,4],[5,null,4],[6,null,5],[2,null,6,true],[2,null,null],[1,null,undefined]
]) {
  const actual = mapTruckProfileToKgmClass({totalAxleCount,wheelbaseMm,isMotorcycle});
  rows.push(['VERIFIED',isMotorcycle?'motorcycle':totalAxleCount+' axles wb_mm '+(wheelbaseMm??'unknown'),'',
    actual===null?'no classification':'classified','','','','','',actual,expected?hgs:'packages/routing/src/tr-national-intelligence.ts:58',
    expected===undefined?(actual===null?'invalid geometry rejected':'invalid geometry classified'):actual===expected?(expected?'match '+expected:'missing wb guarded'):'mismatch','','']);
}
const city = (city,country) => ({kind:'CITY_COUNTRY',city,country});
const tr=city('Istanbul','TR'), an=city('Ankara','TR'), de=city('Munich','DE'), fr=city('Lyon','FR');
async function run() {
  for (const [pickupLocation,deliveryLocation,payloadKg,via] of [
    [tr,an,0],[tr,an,18000],[de,fr,0],[de,fr,18000],[tr,fr,18000,de],[tr,city('MissingCity','TR'),18000]
  ]) {
    const res = await makeEngine().calculateRoutes({
      pickupLocation,deliveryLocation,payloadKg,
      waypoints:via?[{location:via,dwellMinutes:30,payloadDeltaKg:-8000}]:[],
      currency:'EUR',objectives:['FASTEST'],avoidTolls:false,avoidFerry:false,avoidCountries:[],
      existingVignettes:[],allowFallbackProvider:false,exchange:[],variableOnly:false,persistSnapshot:false
    },{tenantId:ORG_ID,vehicleAsset:baseAsset({payloadKg}),finance:baseFinance(),nowIso:'2026-12-15T06:00:00Z'});
    const a=res.alternatives[0], e=a?.economicSummary;
    rows.push(['VERIFIED',[pickupLocation,via,deliveryLocation].filter(Boolean).map(p=>p.city).join(' > '),
      payloadKg,res.status,a?.legs.map(l=>l.payloadKg).join('|'),a?.totalDistanceKm,e?.fuelLitres,
      e?.economicScope,e?.totalCost,'','packages/routing/src/adapters/fixture.ts','UNKNOWN real road and Velocost',a?.isRecommended,res.selectedAlternativeId]);
  }
  const csv=rows.map(r=>r.join(',')).join('\n')+'\n';
  console.log(csv);
  fs.writeFileSync(path.resolve(__dirname,'../BENCHMARK_RESULTS.csv'),csv);
}
run();
