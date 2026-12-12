import {Body,Controller,Get,NotFoundException,Param,Post,Query,Req} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {idSchema,manifestView,marketTerms,marketBidTerms,pageQuerySchema,planAction,planRequest,registeredTechnical,
  type PlanAction,type PlanRequest} from '@freightos/contracts';
import {allocateCommon,decimal,money} from '@freightos/cpie';
import {manifestProgress,optimise,type Job,type Capacity} from '@freightos/matching';
import {buildTruckRouteProfile,commercialScope} from '@freightos/routing';
import type {Prisma,PlanState,TripStatus} from '@prisma/client';
import {z} from 'zod';
import {OrganizationAccess} from './authorization';
import {AuditLogs} from './audit-logs';
import {SchemaPipe,type ApiRequest} from './http';
import {canonical,json} from './finance-estimates';
import {marketActor,notice} from './marketplace-access';
import {Contract} from './openapi';
import {operationConflict,OperationsStore} from './operations-store';
import {verifyAssignment,usesVehicle,runningTrip} from './trip-rules';

type Tx=Prisma.TransactionClient;
const include={events:{orderBy:{version:'asc'}},trip:{include:{financeEntries:{where:{kind:'COST',reversedAt:null}}}}} as const;
type Row=Prisma.SharedPlanGetPayload<{include:typeof include}>;
const scoped={auth:true,scoped:true};
function fail(code:string):never { return operationConflict(code,'Plan, zaman veya yük bilgilerini kontrol edin.'); }

async function calculate(tx:Tx,organizationId:string,input:PlanRequest) {
  const {vehicleId,driverId,trailerId,bookingIds}=input;
  const vehicle=await tx.vehicle.findFirst({where:{organizationId,id:vehicleId}});
  const trailer=trailerId?await tx.vehicle.findFirst({where:{organizationId,id:trailerId}}):null;
  const driver=await tx.driver.findFirst({where:{organizationId,id:driverId}});
  const rows=await tx.transportBooking.findMany({where:{carrierId:organizationId,id:{in:bookingIds},status:'CONFIRMED'},
    include:{listing:{select:{organizationId:true,status:true,version:true}},freight:true}});
  if(!vehicle||!driver||trailerId&&!trailer||rows.length!==bookingIds.length) throw new NotFoundException();
  if(vehicle.type==='TRAILER'||(vehicle.type==='TRACTOR')!==!!trailer||trailer&&trailer.type!=='TRAILER') fail('COMBINATION');
  const motor=registeredTechnical.parse(vehicle.registeredTechnical??{});
  const cargo=trailer?registeredTechnical.parse(trailer.registeredTechnical??{}):motor;
  const unit=trailer??vehicle;
  const space=cargo.space;
  const tare=motor.space?.operatingTareKg;
  const capacity:Capacity={space,volumeM3:unit.volumeM3,pallets:unit.pallets,
    payloadKg:unit.payloadKg===null?null:Math.min(unit.payloadKg,vehicle.payloadKg??unit.payloadKg),
    tareKg:trailer?(tare&&space?.operatingTareKg?tare+space.operatingTareKg:null):tare??null,
    grossKg:trailer?motor.maxCombinationKg:motor.maxGrossKg};
  const ordered=bookingIds.map(id=>rows.find(r=>r.id===id)!);
  const jobs:Job[]=ordered.map(r=>{
    const snapshot=r.snapshot as {listing:unknown;terms:unknown};
    const l=marketTerms.parse(snapshot.listing), bid=marketBidTerms.parse(snapshot.terms);
    if(!r.freight||r.freight.status!=='ACTIVE'||r.listing.status!=='BOOKED'||r.listingVersion!==r.listing.version||
      r.freight.weightKg!==l.weightKg) fail('BOOKING_CHANGED');
    if([l.vehicleType,bid.vehicleType].some(v=>v&&v!==vehicle.type)||
      [l.trailerKind,bid.trailerKind].some(t=>t&&(!trailer||t!==cargo.trailerKind))) fail('BODY');
    const p=Date.parse(bid.pickupAt),d=Date.parse(bid.deliveryAt);
    if(p<Date.parse(l.pickup.start)||p>Date.parse(l.pickup.end)||d<Date.parse(l.delivery.start)||d>Date.parse(l.delivery.end)) fail('WINDOW');
    return {id:r.id,title:l.title,from:l.originCity,to:l.destinationCity,pickup:[p,p],delivery:[d,d],
      price:bid.price,currency:bid.currency,taxBasis:bid.taxBasis,shipment:l.shipment,mode:l.mode,
      weightKg:l.weightKg,volumeM3:l.volumeM3,pallets:l.pallets,adr:l.adr,temperatureC:l.temperatureC};
  });
  const search=optimise(capacity,jobs,{order:input.order});
  const starts=new Date(Math.min(...jobs.map(j=>j.pickup[0])));
  const ends=new Date(Math.max(...jobs.map(j=>j.delivery[0]+(j.shipment?.deliveryMinutes??0)*60000)));
  const profiles=search.best?.stops.map(s=>buildTruckRouteProfile({vehicleId,trailerId,vehicleType:vehicle.type,
    tractorCurbKg:tare,trailerCurbKg:trailer?space?.operatingTareKg:null,tractorMaxGrossKg:motor.maxGrossKg,
    technicalMaxCombinationKg:motor.maxCombinationKg,payloadKg:s.after.kg,totalLengthMm:!trailer?space?.externalMm?.[0]:null,
    totalWidthMm:!trailer?space?.externalMm?.[1]:null,totalHeightMm:!trailer?space?.externalMm?.[2]:null,
    axleCount:!trailer?space?.axleLimitsKg?.length:null,euroClass:motor.space?.euroClass,co2Class:motor.space?.co2Class,
    fuelEnergyType:motor.energy}));
  const rules=commercialScope({country:ordered[0].freight!.originCountry,day:starts.toISOString().slice(0,10),
    motorKg:motor.maxGrossKg,combinationKg:capacity.grossKg??null,axles:trailer?undefined:space?.axleLimitsKg?.length,
    wheelbaseMm:space?.wheelbaseMm,operation:ordered.some(r=>r.freight!.originCountry!==r.freight!.destinationCountry)?'INTERNATIONAL':'DOMESTIC'});
  const snapshot={input,jobs,search,capacity,profiles,rules,provider:'UNAVAILABLE',
    versions:[vehicle,driver,trailer,...ordered.map(r=>r.freight)].map(x=>x?.updatedAt.toISOString()??null)};
  return {snapshot,ordered,vehicle,trailer,driver,starts,ends};
}
type Snapshot=Awaited<ReturnType<typeof calculate>>['snapshot'];
function progress(row:Row,event?:PlanAction['event']){
  const s=row.snapshot as unknown as Snapshot;
  const events=row.events.flatMap(e=>{
    const action=planAction.parse(e.detail);
    return action.event?[action.event]:[];
  });
  if(event) events.push(event);
  try{return manifestProgress(s.jobs,s.search.best?.order??[],events);}
  catch{return fail('INVALID_STOP');}
}
function show(row:Row) {
  const {jobs,search}=row.snapshot as unknown as Snapshot;
  const best=search.best;
  const entries=row.trip?.financeEntries??[];
  const actual=entries.length && entries.every(e=>e.currency===best?.economics.currency &&
    (e.details as {taxBasis?:string}).taxBasis===jobs[0].taxBasis && (e.details as {classification:string}).classification==='ECONOMIC')
    ?money(entries.reduce((n,e)=>n.add(e.amount.toString()),decimal())):null;
  return manifestView.parse({...row,expires:row.expires?.toISOString()??null,jobs,
    partial:search.partial,checked:search.checked,rejected:best?[]:search.rejected,
    alternatives:search.alternatives.map(r=>r.order),review:best?.review??[],stops:best?.stops??[],
    ...(best??search.baseline).economics,...progress(row),
    ledger:actual?{total:actual,shares:allocateCommon(actual,Object.fromEntries(jobs.map(j=>[j.id,j.weightKg]))).shares}:null});
}

@Controller('manifests')
export class ManifestController {
  constructor(private readonly store:OperationsStore,private readonly audit:AuditLogs){}

  @Get()
  @OrganizationAccess('marketplace-book')
  @Contract({...scoped,query:pageQuerySchema,result:manifestView.array()})
  async list(@Req() req:ApiRequest,@Query(new SchemaPipe(pageQuerySchema)) q:z.infer<typeof pageQuerySchema>){
    return this.store.write(req,'marketplace-book',async tx=>{
      const {organizationId}=await marketActor(tx,req,'carrier');
      return (await tx.sharedPlan.findMany({where:{organizationId},orderBy:[{createdAt:'desc'},{id:'asc'}],
        take:q.limit,skip:(q.page-1)*q.limit,include})).map(show);
    });
  }

  @Post()
  @OrganizationAccess('marketplace-book')
  @Contract({...scoped,body:planRequest,result:manifestView})
  create(@Req() req:ApiRequest,@Body(new SchemaPipe(planRequest)) input:PlanRequest){
    return this.store.write(req,'marketplace-book',async(tx,organizationId)=>{
      await marketActor(tx,req,'carrier');
      const prior=await tx.sharedPlan.findUnique({where:{id:input.id},include});
      if(prior){
        if(prior.organizationId!==organizationId) throw new NotFoundException();
        if(canonical((prior.snapshot as unknown as Snapshot).input)!==canonical(input)) fail('DUPLICATE');
        return show(prior);
      }
      const {snapshot,starts,ends}=await calculate(tx,organizationId,input);
      const {id,vehicleId,driverId,trailerId}=input;
      const row=await tx.sharedPlan.create({data:{id,organizationId,vehicleId,driverId,trailerId,starts,ends,
        snapshot:json(snapshot),bookings:{create:input.bookingIds.map(bookingId=>({bookingId}))}},include});
      await this.audit.record(req,'MARKETPLACE_CHANGED',{resourceId:id},tx);
      return show(row);
    });
  }

  @Post(':id')
  @OrganizationAccess('marketplace-book')
  @Contract({...scoped,body:planAction,result:manifestView})
  change(@Req() req:ApiRequest,@Param('id',new SchemaPipe(idSchema)) id:string,@Body(new SchemaPipe(planAction)) cmd:PlanAction){
    return this.store.write(req,'marketplace-book',async(tx,organizationId)=>{
      const {userId:actorId}=await marketActor(tx,req,'carrier');
      const row=await tx.sharedPlan.findFirst({where:{id,organizationId},include});
      if(!row) throw new NotFoundException();
      const {version,action,event}=cmd;
      if(row.version!==version) {
        if(row.events.some(e=>e.version===version&&canonical(e.detail)===canonical(cmd))) return show(row);
        fail('STALE_VERSION');
      }
      if(!!event!==(action==='STOP')) fail('INVALID_STOP');
      const {input,search,jobs}=row.snapshot as unknown as Snapshot;
      let state:PlanState=row.state,tripId=row.tripId,expires=row.expires;
      const now=new Date();
      const move=async(status:TripStatus)=>{
        const current=row!.trip!;
        await tx.trip.update({where:{id:current.id},data:{status,version:{increment:1},
          ...(status==='LOADING'&&{startedAt:now}),...(status==='DELIVERED'&&{deliveredAt:now}),
          events:{create:{actorId,previous:current.status,next:status}}}});
        await this.audit.record(req,'TRIP_STATUS_CHANGED',{resourceId:current.id},tx);
      }
      if(action==='RELEASE'&&['DRAFT','RESERVED'].includes(state)) {state='RELEASED';expires=null;}
      else if((action==='RESERVE'&&state==='DRAFT')||(action==='CONFIRM'&&state==='RESERVED')||(action==='DISPATCH'&&state==='CONFIRMED')){
        const {snapshot,ordered,vehicle,trailer,driver,starts,ends}=await calculate(tx,organizationId,input);
        if(!search.best||!search.best.economics.currency||!snapshot.capacity.payloadKg||canonical(snapshot)!==canonical(row.snapshot)) fail('STALE_PLAN');
        if(starts<=now||expires&&expires<=now) fail('EXPIRED');
        const warnings=new Set<string>();
        for(const r of ordered) {
          const result=await verifyAssignment(tx,organizationId,{vehicleId:vehicle.id,driverId:driver.id,trailerId:row.trailerId,
            freightId:r.freightId!,status:'PLANNED',plannedPickup:starts.toISOString(),plannedDelivery:ends.toISOString(),
            requiredEquipment:marketTerms.parse((r.snapshot as {listing:unknown}).listing).equipment,note:null},tripId??undefined,
            undefined,{sharedPlanId:id,enforceMandatoryDocuments:process.env.NODE_ENV==='production'||process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK==='true'});
          result.warnings.forEach(w=>warnings.add(w));
        }
        if(action==='RESERVE'){state='RESERVED';expires=new Date(Math.min(+starts,+now+900000));}
        else if(action==='CONFIRM'){
          if(!cmd.review) fail('MANUAL_REVIEW_REQUIRED');
          state='CONFIRMED';expires=null;
          const first=ordered[0].freight!;
          const trip=await tx.trip.create({data:{organizationId,reference:'ML-'+randomUUID().slice(0,16),freightId:first.id,
            vehicleId:vehicle.id,trailerId:row.trailerId,driverId:driver.id,vehiclePlate:vehicle.plate,trailerPlate:trailer?.plate,
            driverName:driver.firstName+' '+driver.lastName,status:'PLANNED',plannedPickup:starts,plannedDelivery:ends,warnings:[...warnings],
            snapshot:{cargo:'ML · '+jobs.length,originCity:search.best.stops[0].site,destinationCity:search.best.stops.at(-1)!.site,
              originCountry:ordered.find(r=>r.id===search.best!.order[0].slice(1))!.freight!.originCountry,
              destinationCountry:ordered.find(r=>r.id===search.best!.order.at(-1)!.slice(1))!.freight!.destinationCountry,
              weightKg:Math.max(...search.best.stops.map(s=>s.after.kg)),pickupDate:starts.toISOString().slice(0,10)},
            events:{create:{actorId,next:'PLANNED'}}}});
          tripId=trip.id;
          await this.audit.record(req,'TRIP_CREATED',{resourceId:tripId},tx);
          for(const r of ordered) await notice(tx,r.listing.organizationId,'TRANSPORT_STATUS',r.id);
        } else {
          if(await tx.trip.findFirst({where:{organizationId,...runningTrip,OR:[{driverId:driver.id},usesVehicle([vehicle.id,...(trailer?[trailer.id]:[])])]}})) fail('RUNNING');
          state='RUNNING';await move('LOADING');
        }
      } else if(action==='STOP'&&event&&state==='RUNNING'&&tripId&&search.best){
        const before=progress(row),after=progress(row,event);
        if(event.stop.startsWith('D')){
          if(!event.evidenceId) fail('POD_REQUIRED');
          const pod=await tx.epodRecord.findFirst({where:{id:event.evidenceId,organizationId,tripId,stopSequence:before.next+1,isCurrent:true}});
          const sum=(a:number[])=>a.reduce((t,q)=>t+q,0);
          const expected=event.outcome==='OK'?'DELIVERED_CLEAN':event.outcome==='REFUSED'?'REFUSED':
            after.next===before.next?'PARTIAL_DELIVERY':'DELIVERED_WITH_RESERVATIONS';
          if(!pod||pod.deliveryStatus!==expected||pod.expectedQuantity!==sum(before.remaining)||pod.deliveredQuantity!==sum(event.quantities)) fail('POD_MISMATCH');
        }
        if(after.next===search.best.order.length){state='DELIVERED';await move('DELIVERED');}
        else if(row.trip?.status==='LOADING'&&after.next>0) await move('IN_TRANSIT');
      } else if(action==='CLOSE'&&state==='DELIVERED'){state='COMPLETED';await move('COMPLETED');}
      else fail('INVALID_STATE');
      const updated=await tx.sharedPlan.update({where:{id,version},data:{state,expires,tripId,version:{increment:1},
        events:{create:{actorId,version,detail:json(cmd)}}},include});
      await this.audit.record(req,'MARKETPLACE_CHANGED',{resourceId:id},tx);
      return show(updated);
    });
  }
}
