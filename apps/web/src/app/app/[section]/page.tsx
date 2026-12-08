import Workspace from '@/components/workspace';
import {appNav} from '@/lib/demo';
import {notFound} from 'next/navigation';
export function generateStaticParams(){return appNav.map(([section])=>({section}))}
export default async function AppPage({params}:{params:Promise<{section:string}>}){const {section}=await params;if(!appNav.some(([key])=>key===section))notFound();return <Workspace section={section}/>}
