import {z} from 'zod';
import {freightSchema,initialFreight,type Freight} from '@/lib/demo';

export interface FreightRepository{read():Freight[];save(items:Freight[]):boolean}
const storageKey='freightos-demo-v1';
export const browserDemoFreight:FreightRepository={
 read(){try{const raw=localStorage.getItem(storageKey)??localStorage.getItem('freightos-demo');if(!raw)return initialFreight;const result=z.array(freightSchema).safeParse(JSON.parse(raw));return result.success?result.data:initialFreight}catch{return initialFreight}},
 save(items){try{localStorage.setItem(storageKey,JSON.stringify(items));return true}catch{return false}}
};
