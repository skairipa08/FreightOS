import type {ReactNode} from 'react';
export function Metric({icon,label,value,note}:{icon:ReactNode;label:string;value:string;note:string}){return <div className="metric"><div>{icon}</div><small>{label}</small><strong>{value}</strong><em>{note}</em></div>}
