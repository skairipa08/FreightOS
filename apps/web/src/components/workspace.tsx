'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Plus} from 'lucide-react';
import {motion,useReducedMotion} from 'motion/react';
import {appNav,initialFreight,type Freight} from '@/lib/demo';
import {browserDemoFreight} from '@/features/marketplace/services/demo-freight';
import {Dashboard} from '@/features/dashboard/dashboard';
import {Marketplace} from '@/features/marketplace/marketplace';
import {ListingForm} from '@/features/marketplace/components/listing-form';
import {DetailPanel} from '@/features/marketplace/components/detail-panel';
import {AppSidebar} from '@/components/shell/app-sidebar';
import {AppShell} from '@/components/shell/app-shell';
import {AppHeader} from '@/components/shell/app-header';
import {CommandPalette} from '@/components/shell/command-palette';
import {navTranslations} from '@/components/shell/navigation';
import {Button} from '@/components/ui/button';
import './workspace-sprint-02.css';

export default function Workspace({section}:{section:string}){
 const reduce=useReducedMotion();
 const [freight,setFreight]=useState<Freight[]>(initialFreight);
 const [ready,setReady]=useState(false),[collapsed,setCollapsed]=useState(false),[mobile,setMobile]=useState(false),[theme,setTheme]=useState('dark'),[language,setLanguage]=useState('en');
 const [selected,setSelected]=useState<Freight|null>(null),[form,setForm]=useState(false),[palette,setPalette]=useState(false),[notifications,setNotifications]=useState(false),[saveError,setSaveError]=useState(false);
 useEffect(()=>{const timer=setTimeout(()=>{setFreight(browserDemoFreight.read());try{setTheme(localStorage.getItem('freightos-theme')||'dark');setLanguage(localStorage.getItem('freightos-language')||'en')}catch{}setReady(true)},0);return()=>clearTimeout(timer)},[]);
 useEffect(()=>{const handler=(event:KeyboardEvent)=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setPalette(value=>!value)}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)},[]);
 const persist=(items:Freight[])=>{setFreight(items);setSaveError(!browserDemoFreight.save(items))};
 const title=appNav.find(([key])=>key===section)?.[1]||section,heading=navTranslations[language]?.[title]||title,market=section==='marketplace',overview=section==='overview',shipments=section==='shipments';
 return <AppShell theme={theme} ready={ready} sidebar={<> {mobile&&<button className="mobile-scrim" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
  <AppSidebar section={section} language={language} theme={theme} collapsed={collapsed} mobile={mobile} onCollapse={()=>setCollapsed(!collapsed)} onNavigate={()=>setMobile(false)} onTheme={()=>{const next=theme==='dark'?'light':'dark';setTheme(next);try{localStorage.setItem('freightos-theme',next)}catch{}}}/> </>} header={<AppHeader heading={heading} language={language} mobile={mobile} notifications={notifications} onMobile={()=>setMobile(!mobile)} onSearch={()=>setPalette(true)} onNotifications={()=>setNotifications(!notifications)} onLanguage={value=>{setLanguage(value);try{localStorage.setItem('freightos-language',value)}catch{}}}/>}><motion.main className="app-content" key={section} initial={reduce?false:{opacity:.7,y:8}} animate={{opacity:1,y:0}} transition={{duration:reduce?0:0.18}}>{saveError&&<div role="alert" className="save-error">Browser storage is unavailable; changes will be lost on reload.</div>}<div className="content-heading"><div><div className="section-index">DEMO WORKSPACE / {heading.toUpperCase()}</div><h1>{heading}</h1><p>{overview?'A clear view of local sample operations.':market?'Find and manage sample freight listings.':shipments?'Update local demo statuses.':'This capability is planned.'}</p></div>{market&&<Button onClick={()=>{setSelected(null);setForm(true)}}><Plus size={17}/> New listing</Button>}</div>{overview?<Dashboard freight={freight} select={setSelected}/>:market||shipments?<Marketplace freight={freight} select={setSelected}/>:<div className="panel planned-panel"><div className="section-index">PLANNED CAPABILITY</div><h2>{heading} is on the roadmap.</h2><p>This section has no live workflow yet.</p><Link href="/app/overview">Return to overview</Link></div>}</motion.main>
  {selected&&!form&&<DetailPanel item={selected} close={()=>setSelected(null)} changeStatus={status=>{const next={...selected,status};persist(freight.map(item=>item.id===selected.id?next:item));setSelected(next)}} edit={()=>setForm(true)} canEdit={market}/>}
  {form&&<ListingForm initial={selected} close={()=>setForm(false)} save={item=>{persist(selected?freight.map(value=>value.id===selected.id?item:value):[item,...freight]);setForm(false);setSelected(null)}}/>}
  <CommandPalette open={palette} onOpenChange={setPalette}/>
 </AppShell>;
}
