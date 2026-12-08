import {z} from 'zod';
export const freightSchema=z.object({id:z.string().min(1),origin:z.string().min(1),destination:z.string().min(1),cargo:z.string().min(1),weight:z.string(),price:z.number().finite().positive(),status:z.enum(['Open','Matched','In transit']),date:z.string()});
export type Freight = z.infer<typeof freightSchema>;
const storageKey='freightos-demo-v1';
export function readDemoFreight():Freight[]{try{const raw=localStorage.getItem(storageKey)??localStorage.getItem('freightos-demo');if(!raw)return initialFreight;const parsed=z.array(freightSchema).safeParse(JSON.parse(raw));return parsed.success?parsed.data:initialFreight}catch{return initialFreight}}
export function saveDemoFreight(items:Freight[]){try{localStorage.setItem(storageKey,JSON.stringify(items));return true}catch{return false}}
export const initialFreight: Freight[] = [
 {id:'FR-2048',origin:'Rotterdam, NL',destination:'Munich, DE',cargo:'Industrial components',weight:'18.4 t',price:2450,status:'Open',date:'09 Dec'},
 {id:'FR-2049',origin:'Hamburg, DE',destination:'Lyon, FR',cargo:'Consumer goods',weight:'12.8 t',price:1980,status:'Matched',date:'10 Dec'},
 {id:'FR-2050',origin:'Antwerp, BE',destination:'Milan, IT',cargo:'Automotive parts',weight:'21.0 t',price:3120,status:'Open',date:'11 Dec'},
 {id:'FR-2051',origin:'Warsaw, PL',destination:'Prague, CZ',cargo:'Packaging materials',weight:'9.2 t',price:840,status:'In transit',date:'12 Dec'},
];
export const appNav=[['overview','Overview'],['marketplace','Marketplace'],['shipments','Shipments'],['fleet','Fleet'],['drivers','Drivers'],['routes','Routes'],['live-tracking','Live tracking'],['finance','Finance'],['documents','Documents'],['notifications','Notifications'],['settings','Settings']] as const;
