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
    apiFetch('/api/public-status',{cache:'no-store',credentials:'omit',signal:controller.signal})
      .then(async response=>{
        if(!response.ok) return null;
        return await response.json() as { status?: string; productionStatus?: string };
      })
      .catch(()=>null)
      .then(payload=>{
        if(!active) return;
        const label = payload?.status === 'operational'
          ? 'Hizmet aktif (kontrollü)'
          : payload?.status === 'preview'
            ? `Önizleme modu · Üretim: ${payload.productionStatus === 'NO-GO' ? 'NO-GO' : 'kapalı'}`
            : 'Hizmet durumu doğrulanamadı';
        setStatus(label+' · '+new Date().toLocaleTimeString('tr-TR'));
      });
    return ()=>{active=false; clearTimeout(timeout);controller.abort();};
  },[]);
  return <div className="law-status" role="status"><Activity aria-hidden size={18}/> Hizmet durumu · {status}</div>;
}
