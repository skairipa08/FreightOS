'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Search,ArrowUpRight} from 'lucide-react';
import {appNav} from '@/lib/demo';
import {Dialog} from '@/components/ui/dialog';
export function CommandPalette({open,onOpenChange}:{open:boolean;onOpenChange:(value:boolean)=>void}){const router=useRouter(),[query,setQuery]=useState('');return <Dialog open={open} onOpenChange={onOpenChange} title="Search pages"><div className="palette-search"><Search size={19}/><input autoFocus aria-label="Search pages" placeholder="Search pages..." value={query} onChange={event=>setQuery(event.target.value)}/></div>{appNav.filter(([key,label])=>`${key} ${label}`.toLowerCase().includes(query.toLowerCase())).slice(0,7).map(([key,label])=><button className="palette-result" key={key} onClick={()=>{router.push(`/app/${key}`);onOpenChange(false);setQuery('')}}>{label}<ArrowUpRight size={15}/></button>)}</Dialog>}
