'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { request } from '../private-workspace/api-client';
import { Button } from '@/components/ui/button';

export const statusSchema = z.object({
  admin: z.boolean(),
  fresh: z.boolean(),
  enrolled: z.boolean(),
  alerts: z.array(z.object({ id: z.string(), kind: z.string(), createdAt: z.string() })),
  tickets: z.array(
    z.object({
      id: z.uuid(),
      kind: z.string(),
      state: z.string(),
      mine: z.boolean(),
      payload: z.unknown(),
      requestedBy: z.string(),
      expiresAt: z.string(),
    }),
  ),
});
const eventNames: Record<string, string> = {
  NEW_DEVICE: 'Yeni tarayıcıdan oturum açıldı',
  ADMIN_INVITED: 'Yönetici daveti onaylandı',
  PRIVILEGE_CHANGED: 'Üyelik yetkileri değişti',
  MFA_OK: 'İkinci adım doğrulandı',
  MFA_FAILED: 'Doğrulama başarısız',
  FACTOR_REPLACED: 'Doğrulayıcı değiştirildi, tüm oturumlar kapatıldı',
  RECOVERED: 'Kurtarma kodu kullanıldı',
  ENROLL: 'Doğrulayıcı kurulumu başlatıldı',
  PROPOSED: 'İkinci onay istendi',
  APPROVED: 'İşlem onaylandı',
  REJECTED: 'İşlem reddedildi',
  CONSUMED: 'Onay kullanıldı',
};
const idSchema = z.object({ id: z.uuid() });
const format = (date: string) => new Date(date).toLocaleString('tr-TR');
type Props = { organizationId: string; userId?: string };

export function DualApproval({ organizationId, kind, payload }: Props & { kind: string; payload: unknown }) {
  const action = useMutation({
    mutationFn: (snapshot: string) =>
      request('/security/propose', idSchema, {
        organizationId,
        method: 'POST',
        body: { kind, payload: JSON.parse(snapshot) },
      }),
  });
  return (
    <div className="security-approval">
      <Button
        type="button"
        className="secondary"
        disabled={action.isPending}
        onClick={() => action.mutate(JSON.stringify(payload))}
      >
        İkinci yönetici onayı iste
      </Button>
      {action.error && <p role="alert">{action.error.message}</p>}
      {action.data && action.variables === JSON.stringify(payload) && (
        <p role="status">
          Talep kaydedildi. Diğer yönetici güvenlik ekranından onayladıktan sonra aynı işlemi yeniden
          gönderin. Onay süresi 15 dakika.
        </p>
      )}
    </div>
  );
}

export function TrustSecurity({ organizationId, userId }: Props) {
  const status = useQuery({
    queryKey: ['private', userId, organizationId, 'security-status'],
    queryFn: ({ signal }) => request('/security/status', statusSchema, { organizationId, signal }),
    refetchInterval: 30000,
  });
  const [secret, setSecret] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const act = useMutation({
    mutationFn: async (data: FormData) => {
      const password = data.get('password');
      const code = data.get('code');
      data.delete('password');
      data.delete('code');
      if (!code) {
        const setup = await request('/security/enroll', z.object({ secret: z.string() }), {
          organizationId,
          method: 'POST',
          body: { password },
        });
        setSecret(setup.secret);
      } else {
        const result = await request('/security/challenge', z.object({ codes: z.array(z.string()) }), {
          organizationId,
          method: 'POST',
          body: { password, code },
        });
        setCodes(result.codes);
        setSecret('');
        await status.refetch();
      }
    },
  });
  const review = useMutation({
    mutationFn: (body: { id: string; approve: boolean }) =>
      request('/security/decide', idSchema, { organizationId, method: 'POST', body }),
    onSuccess: () => void status.refetch(),
  });
  const d = status.data;
  if (status.error)
    return (
      <p role="alert">
        Güvenlik bilgileri alınamadı.{' '}
        <button type="button" onClick={() => void status.refetch()}>
          Yenile
        </button>
      </p>
    );
  if (!d) return <p role="status">Güvenlik bilgileri yükleniyor…</p>;
  return (
    <section className="private-panel" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
      <h2>Güvenlik ve işlem onayları</h2>
      {!d.fresh && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            act.mutate(new FormData(event.currentTarget));
            event.currentTarget.reset();
          }}
        >
          <p>Hassas işlemler için parolanızı ve doğrulayıcı kodunuzu girin. Erişim 10 dakika geçerlidir.</p>
          {!d.enrolled && !secret && (
            <p>
              Önce doğrulayıcı uygulamanızı bağlayın. Yarım kalan kurulum 10 dakika sonra yeniden
              başlatılabilir.
            </p>
          )}
          {secret && (
            <p>
              Bu gizli anahtarı doğrulayıcı uygulamanıza elle ekleyin. Paylaşmayın. <code>{secret}</code>
            </p>
          )}
          <div className="private-fields">
            <label>
              Mevcut parola
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            {(d.enrolled || secret) && (
              <label>
                Doğrulama veya kurtarma kodu
                <input
                  name="code"
                  autoComplete="one-time-code"
                  required
                  maxLength={32}
                  pattern="[0-9]{6}|[a-f0-9]{32}"
                />
              </label>
            )}
          </div>
          <Button type="submit" disabled={act.isPending}>
            {d.enrolled || secret ? 'Doğrula' : 'Kurulumu başlat'}
          </Button>
          {act.error && (
            <p role="alert">
              Doğrulama tamamlanamadı. Bilgilerinizi kontrol edin. Beş hatalı koddan sonra 10 dakika bekleyin.
            </p>
          )}
        </form>
      )}
      {d.fresh && codes.length > 0 && (
        <article>
          <h3>Kurtarma kodları</h3>
          <p>
            Bu tek kullanımlık kodları güvenli bir yerde saklayın. Yeniden gösterilmez. Kullanıldığında diğer
            oturumlar kapatılır.
          </p>
          {codes.map((code) => (
            <p key={code}>
              <code>{code}</code>
            </p>
          ))}
          <Button type="button" onClick={() => setCodes([])}>
            Kaydettim, gizle
          </Button>
        </article>
      )}
      {d.admin && d.fresh && (
        <>
          <p role="status">Yönetici doğrulaması etkin.</p>
          <h3>İşlem talepleri</h3>
          {d.tickets.length === 0 && <p>Bekleyen işlem yok.</p>}
          {d.tickets.map((t) => (
            <details key={t.id}>
              <summary>
                {t.kind} · {t.mine ? 'Talebim' : 'İnceleme'} ·{' '}
                {t.state === 'APPROVED' ? 'Onaylandı' : 'Bekliyor'}
              </summary>
              <p>
                Talep eden {t.requestedBy} · Son süre {format(t.expiresAt)}
              </p>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {JSON.stringify(t.payload, null, 2)}
              </pre>
              {!t.mine && t.state === 'PENDING' && (
                <div className="private-actions">
                  <Button
                    type="button"
                    disabled={review.isPending}
                    onClick={() => review.mutate({ id: t.id, approve: true })}
                  >
                    Onayla
                  </Button>
                  <Button
                    type="button"
                    className="secondary"
                    disabled={review.isPending}
                    onClick={() => review.mutate({ id: t.id, approve: false })}
                  >
                    Reddet
                  </Button>
                </div>
              )}
            </details>
          ))}
          {review.error && <p role="alert">{review.error.message}</p>}
        </>
      )}
      <h3>Hesap uyarıları</h3>
      <p>Yeni tarayıcı algılama cihaz çerezine dayanır. Çerezi silmek yeni bir uyarı oluşturabilir.</p>
      {d.alerts.map((a) => (
        <p key={a.id}>
          {eventNames[a.kind] ?? a.kind} · <time dateTime={a.createdAt}>{format(a.createdAt)}</time>
        </p>
      ))}
      <Button type="button" className="secondary" onClick={() => void status.refetch()}>
        Güvenlik kaydını yenile
      </Button>
    </section>
  );
}
