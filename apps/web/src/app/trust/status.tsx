'use client';

import { apiFetch } from '@/lib/api-fetch';
import {useEffect,useState} from 'react';
import {Activity} from 'lucide-react';

export function ServiceStatus(){
  const [status,setStatus]=useState('Kontrol ediliyor…');
  useEffect(()=>{
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),8000);
    let active=true;
    apiFetch('/api/v1/ready',{cache:'no-store',credentials:'omit',signal:controller.signal})
      .then(async response=>response.ok && (await response.json()).status==='ready')
      .catch(()=>false)
      .then(ok=>{
        if(active)setStatus((ok?'API hazır':'API durumu doğrulanamadı')+' · '+new Date().toLocaleTimeString('tr-TR'));
      });
    return ()=>{active=false; clearTimeout(timeout);controller.abort();};
  },[]);
  return <div className="law-status" role="status"><Activity aria-hidden size={18}/> Hizmet durumu · {status}</div>;
}
