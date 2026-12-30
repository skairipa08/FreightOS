'use client';

import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { DualApproval } from '@/features/accounts/trust-security';
import { request } from '@/features/private-workspace/api-client';
import { checkedScope, reviewChecks, type ReviewKind } from './review-checks';
import './policies.css';

const endpoint = '/trust/verification';
const labels = ['Hesap', 'İletişim', 'İşletme', 'Temsil yetkisi', 'Taşıma belgeleri', 'Doğrulanmış işlem geçmişi'];
const states = { APPROVED: 'Onaylandı', REJECTED: 'Reddedildi', SUSPICIOUS: 'Şüpheli işlem incelemesi' };
const review = z.object({
  level: z.number(), revision: z.number(), status: z.enum(['APPROVED', 'REJECTED', 'SUSPICIOUS']),
  scope: z.string(), reviewedAt: z.string(), expiresAt: z.string().nullable(), valid: z.boolean(),
});
const member = z.object({ email: z.string(), subjectId: z.string(), evidenceRef: z.string().nullable(), review: review.nullable() });
const queue = z.object({
  members: member.array(),
  documents: z.object({ id: z.string(), category: z.string(), validUntil: z.string() }).array(),
});
const date = (s: string) => new Date(s).toLocaleString('tr-TR');

function Result({ row }: { row: z.infer<typeof review> | null }) {
  if (!row) return <p>Bu şirkette henüz bir inceleme sonucu yok.</p>;
  return <>
    <strong>Seviye {row.level} · {labels[row.level]} · {row.status === 'APPROVED' && !row.valid ? 'Geçersiz veya süresi doldu' : states[row.status]}</strong>
    <p>{row.scope}</p>
    <small>İnceleme {date(row.reviewedAt)} {row.expiresAt && '· Son geçerlilik ' + date(row.expiresAt)}</small>
  </>;
}

function ReviewForm({ organizationId, item, refresh }: {
  organizationId: string; item: z.infer<typeof member>; refresh: () => void;
}) {
  const [scope, setScope] = useState('');
  const [evidence, setEvidence] = useState('');
  const [expiry, setExpiry] = useState('');
  const [level, setLevel] = useState(0);
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState<ReviewKind>('shipper');
  const [checked, setChecked] = useState<string[]>([]);
  const approve = status === 'APPROVED';
  const profile: ReviewKind | undefined = level >= 4 ? 'carrier' : level === 3 ? 'shipper' : level === 1 && kind === 'driver' ? 'driver' : undefined;
  const checklist = approve && profile;
  const input = {
    subjectId: item.subjectId, revision: (item.review?.revision ?? 0) + 1,
    level, status, scope: checklist ? checkedScope(checklist, checked) : scope.trim(), evidenceRef: evidence.trim(),
    expiresAt: approve && expiry ? new Date(expiry + 'T00:00:00Z').toISOString() : null,
  };
  const save = useMutation({
    mutationFn: () => request(endpoint + '/reviews', review, { organizationId, method: 'POST', body: input }),
    onSuccess: refresh,
  });
  const ready = !!status && input.scope.length >= 3 && input.evidenceRef.length >= 3 && (!approve || !!expiry);
  return <>
    <Result row={item.review} />
    {item.evidenceRef && <p>Son kanıt referansı · {item.evidenceRef}</p>}
    <form onSubmit={event => { event.preventDefault(); if (ready && !save.isPending) save.mutate(); }}>
      <label>İncelenen seviye
        <select value={level} onChange={e => { setLevel(Number(e.target.value)); setChecked([]); }}>
          {labels.map((label, i) => <option key={i} value={i}>{i} · {label}</option>)}
        </select>
      </label>
      <label>Karar
        <select required value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Karar seçin</option>
          {Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {approve && level === 1 && <label><input type="checkbox" checked={kind === 'driver'}
        onChange={e => { setKind(e.target.checked ? 'driver' : 'shipper'); setChecked([]); }} />
        Sürücü belgelerini incele (şirket yetkisi vermez)</label>}
      {checklist ? <fieldset>
        <legend>{reviewChecks[checklist][0]} · Belge kontrolü</legend>
        {reviewChecks[checklist].slice(1).map(check => <label key={check}>
          <input type="checkbox" required checked={checked.includes(check)}
            onChange={e => setChecked(e.target.checked ? [...checked, check] : checked.filter(value => value !== check))} />
          {check}
        </label>)}
        <small>Her kaydı kanıtla karşılaştırın. İşaretlenen kapsam hesap sahibine gösterilir.</small>
      </fieldset> : <label>Kapsam (hesap sahibine gösterilir)
        <input required minLength={3} maxLength={180} value={scope} onChange={e => setScope(e.target.value)} />
      </label>}
      <label>Kanıt referansı (kişisel veri girmeyin)
        <input required minLength={3} maxLength={100} value={evidence} onChange={e => setEvidence(e.target.value)} />
      </label>
      {approve && <label>Geçerlilik sonu (UTC 00.00)
        <input type="date" required value={expiry} onChange={e => setExpiry(e.target.value)} />
      </label>}
      {approve && <small>Önce aşağıdan ikinci onayı isteyin. Bağımsız yönetici onayından sonra aynı bilgilerle kararı kaydedin.</small>}
      {save.error && <p role="alert">{save.error.message}</p>}
      <Button type="submit" disabled={!ready || save.isPending}>Kararı kaydet</Button>
    </form>
    {approve && ready && <DualApproval kind="verification" organizationId={organizationId} payload={input} />}
  </>;
}

function Reviews({ organizationId, userId }: { organizationId: string; userId: string }) {
  const [selected, setSelected] = useState('');
  const result = useQuery({
    queryKey: ['private', userId, organizationId, 'verification-reviews'],
    queryFn: ({ signal }) => request(endpoint + '/reviews', queue, { organizationId, signal }),
    retry: false, gcTime: 0,
  });
  const item = result.data?.members.find(row => row.subjectId === selected);
  return <details>
    <summary>Hesap ve belge incelemeleri</summary>
    <Button type="button" className="secondary" onClick={() => void result.refetch()}>Yenile</Button>
    {result.isFetching && <p role="status">İncelemeler yükleniyor…</p>}
    {result.error ? <p role="alert">{result.error.message}</p> : result.data && <>
      <h3>Süresi dolan veya 30 gün içinde dolacak belgeler</h3>
      {!result.data.documents.length && <p>İncelenecek belge yok.</p>}
      {result.data.documents.map(doc => <p key={doc.id}>{doc.category} · {doc.id} · {doc.validUntil.slice(0,10)}</p>)}
      <label>İncelenecek üye
        <select value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">Üye seçin</option>
          {result.data.members.map(row => <option key={row.subjectId} value={row.subjectId}>
            {row.email} · {row.review ? row.review.status === 'APPROVED' && !row.review.valid ? 'Geçersiz' : states[row.review.status] : 'İncelenmedi'}
          </option>)}
        </select>
      </label>
      {item && <ReviewForm key={item.subjectId + '-' + item.review?.revision} organizationId={organizationId}
        item={item} refresh={() => void result.refetch()} />}
    </>}
  </details>;
}

export function TrustVerification({ organizationId, admin, userId }: { organizationId: string; admin: boolean; userId: string }) {
  const result = useQuery({
    queryKey: ['private', userId, organizationId, 'verification'],
    queryFn: ({ signal }) => request(endpoint, z.object({ review: review.nullable() }), { organizationId, signal }),
    gcTime: 0, retry: false, refetchInterval: 60000,
  });
  return <section className="policy-log">
    <h2>Hesap doğrulaması</h2>
    <p>Şirket kapsamındaki manuel inceleme sonucu bir güven garantisi değildir.</p>
    {result.isPending ? <p role="status">Sonuç yükleniyor…</p> : result.error ?
      <p role="alert">{result.error.message}</p> : <Result row={result.data.review} />}
    <details>
      <summary>Doğrulama seviyeleri</summary>
      <ol start={0}>{labels.map(label => <li key={label}>{label}</li>)}</ol>
      <p>Yük pazarı için göndericide en az 3, taşıyıcıda 4 gerekir. Pilot izni, hukuki onay ve zorunlu kabuller ayrıca denetlenir.</p>
    </details>
    {admin && <Reviews userId={userId} key={userId + organizationId} organizationId={organizationId} />}
  </section>;
}
