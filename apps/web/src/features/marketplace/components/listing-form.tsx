'use client';
import {useState} from 'react';
import type {Freight} from '@/lib/demo';
import {Dialog} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';

const fields=[['origin','Origin'],['destination','Destination'],['cargo','Cargo'],['weight','Weight'],['date','Pickup date'],['price','Rate (€)']] as const;
export function ListingForm({initial,close,save}:{initial:Freight|null;close:()=>void;save:(item:Freight)=>void}){
 const [error,setError]=useState('');
 return <Dialog open onOpenChange={open=>{if(!open)close()}} title="Freight listing form" drawer><span className="section-index">MARKETPLACE / DEMO</span><h2>{initial?'Edit listing':'New freight listing'}</h2><form onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget);const origin=String(data.get('origin')).trim(),destination=String(data.get('destination')).trim(),cargo=String(data.get('cargo')).trim(),price=Number(data.get('price'));if(!origin||!destination||!cargo||!Number.isFinite(price)||price<=0){setError('Complete required fields and enter a positive rate.');return}save({id:initial?.id||`FR-${crypto.randomUUID().slice(0,8).toUpperCase()}`,origin,destination,cargo,weight:String(data.get('weight')).trim()||'—',date:String(data.get('date')).trim()||'TBD',price,status:initial?.status||'Open'})}}>{fields.map(([name,label])=><label className="field-label" key={name}>{label.toUpperCase()}<input name={name} type={name==='price'?'number':'text'} min={name==='price'?1:undefined} defaultValue={initial?.[name]||''} placeholder={label} required={['origin','destination','cargo','price'].includes(name)}/></label>)}{error&&<p role="alert" className="form-error">{error}</p>}<Button type="submit">{initial?'Save changes':'Create demo listing'}</Button></form></Dialog>;
}
