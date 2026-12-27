'use client';

import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {useState} from 'react';
import {useQuery,useMutation} from '@tanstack/react-query';
import type {z} from 'zod';
import {trustCase,trustDecision,trustExport,trustKind,trustSubmission} from '@freightos/contracts';
import {Button} from '@/components/ui/button';
import {request} from '../private-workspace/api-client';
import {DualApproval,statusSchema,TrustSecurity} from '../accounts/trust-security';
import {TrustVerification} from './verification';
import {TrustPolicies} from './policies';
import {TrustPortability} from './portability';
import './center.css';

type Props={organizationId:string;userId:string};
type Case=z.infer<typeof trustCase>;
const sections={policies:'Belgeler ve izinler',requests:'Talepler',portability:'Veri aktarımı (Excel/ZIP)',verification:'Doğrulama',security:'Güvenlik uyarıları'};
const kinds={MARKET_SIGNAL:'Pazar yeri incelemesi',ACCESS:'Veriye erişim',EXPORT:'Veri dışa aktarma',CLOSURE:'Hesap kapatma',VULNERABILITY:'Güvenlik açığı',PILOT_FEEDBACK:'Pilot geri bildirimi'};
const labels={OPEN:'Alındı',REVIEW:'İnceleniyor',HOLD:'Beklemede',REJECTED:'Reddedildi',COMPLETED:'Tamamlandı'};
const path='/trust/requests';

export default function Trust(props:Props){
  const params=useSearchParams();
  const section=Object.keys(sections).find(key=>key===params.get('section'))??'policies';
  const {organizationId,userId}=props;
  const security=useQuery({
    queryKey:['private',userId,organizationId,'security-status'],
    queryFn:({signal})=>request('/security/status',statusSchema,{organizationId,signal}),
    refetchInterval:30000,
  });
  const admin=!security.error && !!security.data?.admin && security.data.fresh;
  return <section lang="tr" className="private-panel trust-center">
    <header><h1>Güven Merkezi</h1><Link href="/trust">Güvenlik ve gizlilik bilgileri ↗</Link></header>
    <nav aria-label="Güven Merkezi">{Object.entries(sections).map(([key,title])=>{
      const next=new URLSearchParams(params);
      next.set('section',key);
      next.delete('kind');
      return <Link href={'?'+next} key={key} aria-current={section===key?'page':undefined}>{title}</Link>;
    })}</nav>
    {security.data?.admin && !admin && <p>Yönetim araçları için Güvenlik uyarıları bölümünde iki aşamalı doğrulamayı tamamlayın.</p>}
    {section==='policies' && <TrustPolicies organizationId={organizationId} admin={admin}/>}
    {section==='verification' && <TrustVerification {...props} admin={admin}/>}
    {section==='security' && <TrustSecurity {...props}/>}
    {section==='portability' && <TrustPortability {...props} admin={admin}/>}
    {section==='requests' && <div className="policy-log">
      <h2>Yeni talep</h2>
      <Requests {...props} review={false}/>
      {admin && <><h2>İnceleme sırası</h2><Requests {...props} review/></>}
    </div>}
  </section>;
}

function Requests({organizationId,userId,review}:Props & {review:boolean}){
  const params=useSearchParams();
  const [kind,setKind]=useState(trustKind.safeParse(params.get('kind')).data??'ACCESS');
  const [summary,setSummary]=useState('');
  const route=path+(review?'/admin':'');
  const list=useQuery({
    queryKey:['private',userId,organizationId,route],
    queryFn:({signal})=>request(route,trustCase.array(),{organizationId,signal}),
    gcTime:0,
  });
  const submit=useMutation({
    mutationFn:(body:z.infer<typeof trustSubmission>)=>request(path,trustCase,{organizationId,method:'POST',body}),
    onSuccess:async()=>{setSummary('');await list.refetch();},
  });
  const download=useMutation({mutationFn:async(id:string)=>{
    const data=await request(path+'/'+id+'/export',trustExport,{organizationId});
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.download='hesap-'+id+'.json';
    link.href=url;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }});
  return <>
    {!review && <>
      <form onSubmit={event=>{
        event.preventDefault();
        submit.mutate(trustSubmission.parse({kind,summary,id:crypto.randomUUID()}));
      }}>
        <label>Talep türü<select value={kind} onChange={e=>setKind(trustKind.parse(e.target.value))}>
          {trustKind.options.map(value=><option key={value} value={value}>{kinds[value]}</option>)}
        </select></label>
        {kind==='PILOT_FEEDBACK' && <p>İşlem adımını, beklenen ve gözlenen sonucu ve varsa istek kimliğini yazın.</p>}
        {kind==='EXPORT' && <p>Onay sonrası profilinizi, bu şirketteki taleplerinizi, belge hareketlerinizi ve doğrulama kayıtlarınızı JSON olarak indirebilirsiniz.</p>}
        <label>Açıklama<textarea required minLength={5} maxLength={800} rows={3} value={summary} onChange={e=>setSummary(e.target.value)} aria-describedby="trust-note"/></label>
        <small id="trust-note">En az 5 karakter yazın. Parola, kişisel veri veya yük bilgisi paylaşmayın. Yetkili inceleme ekibi bu açıklamayı görebilir.</small>
        {kind==='CLOSURE' && <label><input type="checkbox" required/> Hesabımın kapatılmasını istiyorum. Talep incelenecek ve saklama yükümlülükleri uygulanacak.</label>}
        <Button type="submit" disabled={submit.isPending||summary.trim().length<5}>Talebi gönder</Button>
        {submit.error && <p role="alert">{submit.error.message}</p>}
        {submit.isSuccess && <p role="status">Talebiniz alındı.</p>}
      </form>
      <h2>Taleplerim</h2>
    </>}
    <Button type="button" className="secondary" onClick={()=>void list.refetch()}>Listeyi yenile</Button>
    {list.isPending && <p role="status">Talepler yükleniyor…</p>}
    {(list.error||download.error) && <p role="alert">{(list.error??download.error)?.message}</p>}
    {!list.error && !list.isPending && !list.data?.length && <p>Talep bulunmuyor.</p>}
    {!list.error && list.data?.map(row=><article key={row.id+row.revision}>
      <h3>{kinds[row.kind]} · {labels[row.status]}</h3>
      <small>{new Date(row.updatedAt).toLocaleString('tr-TR')} · {row.id}</small>
      <p>{row.summary}</p>{row.response && <p>Yanıt · {row.response}</p>}
      {!review && row.kind==='EXPORT' && row.status==='COMPLETED' &&
        <Button disabled={download.isPending} onClick={()=>download.mutate(row.id)}>Verilerimi indir</Button>}
      {review && <Review organizationId={organizationId} row={row} refresh={()=>void list.refetch()}/>}
    </article>)}
  </>;
}

function Review({organizationId,row,refresh}:{organizationId:string;row:Case;refresh:()=>void}){
  const [response,setResponse]=useState('');
  const [status,setStatus]=useState('');
  const decision=useMutation({
    mutationFn:()=>request(path+'/admin',trustCase,{organizationId,method:'POST',
      body:trustDecision.parse({id:row.id,revision:row.revision,status,response})}),
    onSuccess:refresh,
  });
  return <>
    <form onSubmit={e=>{e.preventDefault();decision.mutate();}}>
      <label>Karar<select required value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">Seçin</option>
        {row.status==='REVIEW'?<>
          <option value="HOLD">Beklet</option><option value="REJECTED">Reddet</option>
          <option value="COMPLETED">{row.kind==='CLOSURE'?'Hesabı kapat':'Tamamla'}</option>
        </>:<option value="REVIEW">İncelemeye al</option>}
      </select></label>
      <label>Başvuru sahibine yanıt<textarea required minLength={5} maxLength={500} value={response} onChange={e=>setResponse(e.target.value)}/></label>
      <Button type="submit" disabled={!status||response.trim().length<5||decision.isPending}>Kararı kaydet</Button>
      {decision.error && <p role="alert">{decision.error.message}</p>}
    </form>
    {row.kind==='CLOSURE' && status==='COMPLETED' &&
      <DualApproval organizationId={organizationId} kind="account-closure" payload={{requestId:row.id,revision:row.revision}}/>}
  </>;
}
