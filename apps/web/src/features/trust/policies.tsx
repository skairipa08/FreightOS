'use client';

import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { request } from '@/features/private-workspace/api-client';
import './policies.css';

const copy = z.object({ id:z.string(), version:z.number(), hash:z.string(), title:z.string(), content:z.string() });
const sheet = copy.extend({ document:z.string(), kind:z.enum(['REQUIRED','NOTICE','MARKETING']), effectiveAt:z.string() });
const activity = z.object({
  action:z.enum(['PRESENTED','NOTICE_DELIVERED','ACCEPTED','CONSENTED','REVOKED']),
  document:z.string(), sequence:z.number(), createdAt:z.string(), policyId:z.string(),
});
const account = z.object({ policies:sheet.extend({floor:z.number()}).array(), history:copy.array(), events:activity.array() });
const administration = z.object({publishEnabled:z.boolean(), rows:sheet.extend({
  canReview:z.boolean(), canPublish:z.boolean(), canArchive:z.boolean(),
  affected:z.number(), reviewedAt:z.string().nullable(), publishedAt:z.string().nullable(),
  archivedAt:z.string().nullable(), reaccept:z.boolean(), reviewRef:z.string().nullable(),
}).array()});
const names = { REQUIRED:'Zorunlu kabul', NOTICE:'Aydınlatma', MARKETING:'İsteğe bağlı pazarlama izni' };
const actions = { PRESENTED:'Sunuldu', NOTICE_DELIVERED:'Aydınlatma iletildi', ACCEPTED:'Kabul edildi',
  CONSENTED:'Pazarlama izni verildi', REVOKED:'Pazarlama izni geri alındı' };
const date = (value:string) => new Date(value).toLocaleString('tr-TR');
const endpoint = '/trust/policies';

function Download({row}:{row:z.infer<typeof copy>}) {
  return <a download={row.id+'.txt'} href={'data:text/plain;charset=utf-8,'+encodeURIComponent(row.content)}>
    Metni indir · v{row.version}
  </a>;
}

function Changes({before, after}:{before:string;after:string}) {
  let start=0, end=0;
  const length=Math.min(before.length,after.length);
  while(start<length && before[start]===after[start]) start++;
  while(end<length-start && before.at(-1-end)===after.at(-1-end)) end++;
  return <pre>{after.slice(0,start)}<del>{before.slice(start,before.length-end)}</del>
    <ins>{after.slice(start,after.length-end)}</ins>{after.slice(after.length-end)}</pre>;
}

type Props = {organizationId:string;admin:boolean};
export function TrustPolicies(props: Props) {
  return <Panel key={props.organizationId+props.admin} {...props}/>;
}

function Panel({organizationId,admin}:Props) {
  const [data,setData]=useState<z.infer<typeof account>>();
  const [drafts,setDrafts]=useState<z.infer<typeof administration>>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [revision,reload]=useState(0);
  const [manage,open]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    const options={organizationId,signal:controller.signal};
    request(endpoint,account,options).then(setData).catch(()=>{
      if(!controller.signal.aborted)setError('Belge geçmişi alınamadı.');
    });
    if(admin && manage)request(endpoint+'/admin',administration,options).then(setDrafts).catch(()=>{
      if(!controller.signal.aborted)setError('Yönetim için yetkinizi ve ikinci doğrulamayı kontrol edin.');
    });
    return ()=>controller.abort();
  },[organizationId,admin,manage,revision]);
  const refresh=()=>{setError('');reload(x=>x+1);};
  async function post(body:unknown, office=false) {
    setBusy(true);
    try {
      await request(endpoint+(office?'/admin':''),z.object({id:z.string()}),{organizationId,body,method:'POST'});
      refresh();
      return true;
    } catch {
      setError('İşlem kaydedilmedi. Sürümü, yetkinizi ve onay koşullarını kontrol edin.');
      return false;
    } finally { setBusy(false); }
  }
  function record(row:z.infer<typeof copy>,document:string,action:string) {
    void post({id:row.id,hash:row.hash,action,previous:data?.events.find(e=>e.document===document)?.sequence??0});
  }
  return <section className="policy-log">
    <h2>Belgeler ve izinler</h2>
    <p>Aydınlatma metnini açmak onay vermez. Pazarlama izninizi istediğiniz zaman geri alabilirsiniz.</p>
    {error && <p role="alert">{error} <Button onClick={refresh}>Yenile</Button></p>}
    {!data && !error && <p role="status">Belgeler yükleniyor…</p>}
    {data && <>
      {!data.policies.length && <p>Bu şirket için yürürlükte belge yok.</p>}
      {data.policies.map(row=>{
        const events=data.events.filter(e=>e.document===row.document);
        const last=events[0];
        const presented=last?.policyId===row.id && last.action==='PRESENTED';
        const accepted=events.some(e=>e.action==='ACCEPTED' && data.history.some(h=>h.id===e.policyId && h.version>=row.floor));
        const consent=events.find(e=>e.action==='CONSENTED'||e.action==='REVOKED');
        const granted=consent?.action==='CONSENTED' && consent.policyId===row.id;
        const notice=row.kind==='NOTICE';
        const done=accepted || granted || (notice && last?.policyId===row.id);
        return <article key={row.id}>
          <h3>{row.title} · v{row.version}</h3>
          <p>{names[row.kind]} · {date(row.effectiveAt)} {done && '· '+(notice?'İletildi':granted?'İzin var':'Kabul geçerli')}</p>
          <details onToggle={e=>{
            if(e.currentTarget.open && !done && !presented)record(row,row.document,notice?'NOTICE_DELIVERED':'PRESENTED');
          }}>
            <summary>Metni görüntüle</summary>
            <pre>{row.content}</pre><small>SHA-256 · {row.hash}</small>
            <Download row={row}/>
            {presented && !done && !notice && <Button disabled={busy} onClick={()=>record(row,row.document,row.kind==='REQUIRED'?'ACCEPTED':'CONSENTED')}>
              {row.kind==='REQUIRED'?'Bu sürümü kabul ediyorum':'Pazarlama izni veriyorum'}
            </Button>}
          </details>
        </article>;
      })}
      {data.events.map(e=>{
        if(e.action!=='CONSENTED' || data.events.some(x=>x.document===e.document && x.sequence>e.sequence &&
          (x.action==='CONSENTED'||x.action==='REVOKED'))) return null;
        const row=data.history.find(h=>h.id===e.policyId);
        return row && <Button key={e.sequence} disabled={busy} onClick={()=>record(row,e.document,'REVOKED')}>
          {row.title} · İzni geri al
        </Button>;
      })}
      <details><summary>Geçmiş ({data.events.length})</summary>
        {!data.events.length && <p>Henüz kayıt yok.</p>}
        {data.events.map(e=>{
          const row=data.history.find(h=>h.id===e.policyId);
          return row && <article key={e.sequence}>
            <strong>{row.title} · {actions[e.action]}</strong>
            <p>{date(e.createdAt)}</p><small>SHA-256 · {row.hash}</small><Download row={row}/>
          </article>;
        })}
      </details>
    </>}
    {admin && <details onToggle={e=>{open(e.currentTarget.open);if(!e.currentTarget.open)setDrafts(undefined);}}>
      <summary>Belge yönetimi</summary>
      {drafts && <>
        <p>Hukuki incelemeyi yazardan farklı bir yönetici kaydeder. Yayını inceleyen kişi yapamaz.</p>
        {!drafts.publishEnabled && <p>Yayın dış onaya kadar kapalı.</p>}
        <form onSubmit={e=>{
          e.preventDefault();
          const form=e.currentTarget, fields=new FormData(form);
          void post({...Object.fromEntries(fields),action:'DRAFT',id:crypto.randomUUID(),reaccept:fields.has('reaccept'),
            effectiveAt:new Date(String(fields.get('effectiveAt'))).toISOString()},true).then(ok=>{if(ok)form.reset();});
        }}>
          <label>Belge kodu (yeni sürüm için aynı kod)<input required name="document" pattern="[a-z][a-z0-9\-]{1,49}" placeholder="hizmet"/></label>
          <label>Başlık<input name="title" required minLength={3} maxLength={120}/></label>
          <label>Tür<select name="kind">{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label>Yürürlük tarihi<input required name="effectiveAt" type="datetime-local"/></label>
          <label>Metin<textarea required name="content" minLength={10} maxLength={12000} rows={6}/></label>
          <label><input name="reaccept" type="checkbox" defaultChecked/> Zorunlu belgede yeniden kabul iste</label>
          <Button type="submit" disabled={busy}>Taslağı kaydet</Button>
        </form>
        {drafts.rows.map(row=>{
          const old=drafts.rows.find(p=>p.document===row.document && p.version<row.version && p.publishedAt);
          const ref={id:row.id,hash:row.hash};
          return <details key={row.id}>
            <summary>{row.document} · v{row.version} · {row.archivedAt?'Arşiv':row.publishedAt?'Yayımlandı':row.reviewedAt?'İncelendi':'Taslak'}</summary>
            <h3>{row.title}</h3><p>{names[row.kind]} · {date(row.effectiveAt)} · Etkilenen üye sayısı {row.affected}</p>
            {row.kind==='REQUIRED' && <p>{row.reaccept?'Yeniden kabul gerekli':'Önceki geçerli kabuller korunur'}</p>}
            <p>Önceki yayına göre değişiklikler</p><Changes before={old?.content??''} after={row.content}/>
            <Download row={row}/>
            {row.reviewRef && <p>İnceleme kaydı · {row.reviewRef}</p>}
            {!row.archivedAt && <>
              {row.canReview && <form onSubmit={e=>{
                e.preventDefault();
                void post({...ref,action:'REVIEW',reviewRef:new FormData(e.currentTarget).get('reviewRef')},true);
              }}>
                <label>Hukuki inceleme referansı<input required name="reviewRef" minLength={4} maxLength={150}/></label>
                <Button type="submit" disabled={busy}>İncelemeyi onayla</Button>
              </form>}
              {row.canPublish && <Button disabled={busy||!drafts.publishEnabled} onClick={()=>void post({...ref,action:'PUBLISH'},true)}>Yayımla</Button>}
              {row.canArchive &&
                <Button disabled={busy} onClick={()=>void post({...ref,action:'ARCHIVE'},true)}>Arşivle</Button>}
            </>}
          </details>;
        })}
      </>}
    </details>}
  </section>;
}
