'use client';
import {useMemo} from 'react';
import {getCoreRowModel,useReactTable,flexRender,type ColumnDef} from '@tanstack/react-table';
import {ArrowUpRight} from 'lucide-react';
import type {Freight} from '@/lib/demo';

const eur=(value:number)=>new Intl.NumberFormat('en-DE',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(value);
export function FreightTable({items,select}:{items:Freight[];select:(item:Freight)=>void}){
 const columns=useMemo<ColumnDef<Freight>[]>(()=>[
  {header:'Reference',accessorKey:'id',cell:({row})=><button className="row-open" onClick={()=>select(row.original)}>{row.original.id}</button>},
  {header:'Route',id:'route',cell:({row})=><><strong>{row.original.origin}</strong><span className="route-arrow">→</span><strong>{row.original.destination}</strong></>},
  {header:'Cargo',accessorKey:'cargo'}, {header:'Weight',accessorKey:'weight'}, {header:'Pickup',accessorKey:'date'},
  {header:'Rate',accessorKey:'price',cell:({row})=>eur(row.original.price)},
  {header:'Status',accessorKey:'status',cell:({row})=><span className={`status ${row.original.status.toLowerCase().replace(' ','-')}`}>{row.original.status}</span>},
  {header:'',id:'actions',cell:({row})=><button className="row-open-icon" aria-label={`Open ${row.original.id}`} onClick={()=>select(row.original)}><ArrowUpRight size={16}/></button>}
 ],[select]);
 const table=useReactTable({data:items,columns,getCoreRowModel:getCoreRowModel()});
 return <><div className="table-wrap desktop-freight"><table><thead>{table.getHeaderGroups().map(group=><tr key={group.id}>{group.headers.map(header=><th key={header.id} scope="col">{flexRender(header.column.columnDef.header,header.getContext())}</th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map(row=><tr key={row.id}>{row.getVisibleCells().map(cell=><td key={cell.id}>{flexRender(cell.column.columnDef.cell,cell.getContext())}</td>)}</tr>)}</tbody></table></div><div className="mobile-freight">{items.map(item=><button className="freight-card" key={item.id} onClick={()=>select(item)}><span><b>{item.id}</b><span className={`status ${item.status.toLowerCase().replace(' ','-')}`}>{item.status}</span></span><strong>{item.origin} → {item.destination}</strong><span>{item.cargo} · {item.weight}</span><span><b>{eur(item.price)}</b><span>Pickup {item.date}</span></span></button>)}</div>{!items.length&&<div className="empty">No matching freight found.</div>}</>;
}
