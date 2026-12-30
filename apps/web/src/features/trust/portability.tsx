'use client';

import { apiFetch } from '@/lib/api-fetch';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  dataExportJobViewSchema,
  dataImportJobViewSchema,
  type ImportDatasetKind,
} from '@freightos/contracts';
import { Button } from '@/components/ui/button';
import { request } from '../private-workspace/api-client';

const API_BASE = '/api/v1';

const DATASETS: Array<{ key: ImportDatasetKind; label: string }> = [
  { key: 'VEHICLES', label: 'Araçlar' },
  { key: 'DRIVERS', label: 'Sürücüler' },
  { key: 'FREIGHT', label: 'Yükler' },
  { key: 'TRIPS', label: 'Seferler' },
  { key: 'CUSTOMERS', label: 'Müşteriler' },
  { key: 'FINANCE', label: 'Gelir-Gider' },
];

const EXPORT_STATUS_LABELS: Record<string, string> = {
  QUEUED: 'Sırada',
  PROCESSING: 'Hazırlanıyor',
  READY: 'İndirmeye hazır',
  FAILED: 'Başarısız',
  EXPIRED: 'Süresi doldu',
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export function TrustPortability({ organizationId, userId, admin }: { organizationId: string; userId: string; admin: boolean }) {
  const [dataset, setDataset] = useState<ImportDatasetKind>('CUSTOMERS');
  const [message, setMessage] = useState<string | null>(null);
  const [includeDocuments, setIncludeDocuments] = useState(true);

  const imports = useQuery({
    queryKey: ['private', userId, organizationId, '/data-portability/imports'],
    queryFn: ({ signal }) => request('/data-portability/imports', dataImportJobViewSchema.array(), { organizationId, signal }),
    gcTime: 0,
  });

  const exportsQuery = useQuery({
    queryKey: ['private', userId, organizationId, '/data-portability/exports'],
    queryFn: ({ signal }) => request('/data-portability/exports', dataExportJobViewSchema.array(), { organizationId, signal }),
    enabled: admin,
    refetchInterval: query => {
      const data = query.state.data;
      return data?.some(j => j.status === 'QUEUED' || j.status === 'PROCESSING') ? 2000 : false;
    },
    gcTime: 0,
  });

  const preview = useMutation({
    mutationFn: async (file: File) => {
      const base64Content = await fileToBase64(file);
      return request('/data-portability/imports/preview', dataImportJobViewSchema, {
        organizationId,
        method: 'POST',
        body: {
          dataset,
          fileName: file.name,
          base64Content,
          idempotencyKey: crypto.randomUUID(),
        },
      });
    },
    onSuccess: async job => {
      setMessage(`Önizleme hazır: ${job.validRows} geçerli, ${job.duplicateRows} tekrar, ${job.errorRows} hatalı satır.`);
      await imports.refetch();
    },
  });

  const commit = useMutation({
    mutationFn: (id: string) => request(`/data-portability/imports/${id}/commit`, dataImportJobViewSchema, {
      organizationId,
      method: 'POST',
    }),
    onSuccess: async job => {
      setMessage(`${job.committedRows} kayıt şirket veritabanına aktarıldı.`);
      await imports.refetch();
    },
  });

  const createExport = useMutation({
    mutationFn: () => request('/data-portability/exports', dataExportJobViewSchema, {
      organizationId,
      method: 'POST',
      body: { includeDocuments, ttlHours: 24 },
    }),
    onSuccess: async () => {
      setMessage('Şirket veri taşınabilirliği ZIP arşivi oluşturma sırasına alındı.');
      await exportsQuery.refetch();
    },
  });

  const retryExport = useMutation({
    mutationFn: (id: string) => request(`/data-portability/exports/${id}/retry`, dataExportJobViewSchema, {
      organizationId,
      method: 'POST',
    }),
    onSuccess: async () => {
      await exportsQuery.refetch();
    },
  });

  async function downloadWithAuth(path: string, fileName: string) {
    const res = await apiFetch(`${API_BASE}${path}`, {
      credentials: 'include',
      headers: { 'X-Organization-Id': organizationId },
    }).catch(() => null);
    if (!res?.ok) {
      setMessage('Dosya indirilemedi. Yetkinizi veya süreyi kontrol edin.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="policy-log" style={{ display: 'grid', gap: 20 }}>
      {message && <p role="status">{message}</p>}

      <section style={{ display: 'grid', gap: 10 }}>
        <h2>Excel Şablonları ve İçe Aktarma</h2>
        <p>
          Türkçe sayı (<code>1.234,56</code>) ve tarih (<code>18.12.2026</code>) biçimleri desteklenir.
          Formül ifadeleri güvenlik nedeniyle reddedilir. İçe aktarma önce önizleme oluşturur; kayıtlar yalnızca onayınızla işlenir.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {DATASETS.map(ds => (
            <Button
              key={ds.key}
              type="button"
              className="secondary"
              onClick={() => void downloadWithAuth(`/data-portability/templates/${ds.key}`, `FreightOS-${ds.key}.xlsx`)}
            >
              {ds.label} Şablonu (.xlsx)
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', marginTop: 8 }}>
          <label>
            Veri türü
            <select value={dataset} onChange={e => setDataset(e.target.value as ImportDatasetKind)}>
              {DATASETS.map(ds => <option key={ds.key} value={ds.key}>{ds.label}</option>)}
            </select>
          </label>
          <label>
            Excel / CSV dosyası seç
            <input
              type="file"
              accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              disabled={preview.isPending}
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) preview.mutate(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {(preview.error || commit.error) && (
          <p role="alert">{(preview.error ?? commit.error)?.message}</p>
        )}

        <h3>İçe Aktarma Geçmişi</h3>
        {imports.isPending && <p role="status">Yükleniyor…</p>}
        {!imports.isPending && !imports.data?.length && <p>Henüz içe aktarma işi yok.</p>}
        {imports.data?.map(job => (
          <article key={job.id}>
            <h3>{DATASETS.find(d => d.key === job.dataset)?.label ?? job.dataset} · {job.fileName}</h3>
            <small>
              Durum: {job.status} · Toplam: {job.totalRows} · Geçerli: {job.validRows} · Tekrar: {job.duplicateRows} · Hata: {job.errorRows} · İşlenen: {job.committedRows}
            </small>
            {job.errors.length > 0 && (
              <ul>
                {job.errors.slice(0, 5).map((err, i) => (
                  <li key={`${job.id}-err-${i}`}>
                    Satır {err.row}{err.column ? ` (${err.column})` : ''}: {err.message}
                  </li>
                ))}
              </ul>
            )}
            {job.status === 'PREVIEWED' && job.dataset === 'FINANCE' && (
              <p>Yalnız doğrulanmış sefer referansı (<code>Sefer Referansi</code>) eşleşen gelir-gider satırları içe aktarılabilir.</p>
            )}
            {job.status === 'PREVIEWED' && job.dataset === 'TRIPS' && (
              <p>Sefer önizlemesi araç plakasını ve tarih aralığını doğrular; yük/sürücü eşleştirmesi olmadan doğrudan sefer oluşturulmaz.</p>
            )}
            {job.status === 'PREVIEWED' && job.validRows > 0 && job.dataset !== 'TRIPS' && (
              <Button disabled={commit.isPending} onClick={() => commit.mutate(job.id)}>
                {job.dataset === 'FINANCE'
                  ? `${job.validRows} Doğrulanmış Finans Satırını İçe Aktar`
                  : `${job.validRows} Geçerli Satırı Onayla ve İçe Aktar`}
              </Button>
            )}
          </article>
        ))}
      </section>

      <section style={{ display: 'grid', gap: 10 }}>
        <h2>Şirket Veri Taşınabilirliği (ZIP Arşivi)</h2>
        <p>
          Asenkron ZIP paketi; <code>Araclar.xlsx</code>, <code>Suruculer.xlsx</code>, <code>Seferler.xlsx</code>,{' '}
          <code>Musteriler.xlsx</code>, <code>Gelir-Gider.xlsx</code>, <code>CPIE-Hesaplamalari.xlsx</code>,{' '}
          <code>Abonelik-Gecmisi.pdf</code>, izin verilen belgeler ve SHA-256 doğrulamalı <code>manifest.json</code> içerir.
        </p>
        {!admin ? (
          <p>Şirket geneli ZIP dışa aktarımı için yönetici yetkisi ve iki aşamalı doğrulama gereklidir.</p>
        ) : (
          <>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={includeDocuments}
                onChange={e => setIncludeDocuments(e.target.checked)}
              />
              İzin verilen ve karantinada olmayan belgeleri pakete dahil et
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button disabled={createExport.isPending} onClick={() => createExport.mutate()}>
                Yeni ZIP Arşivi Hazırla
              </Button>
              <Button type="button" className="secondary" onClick={() => void exportsQuery.refetch()}>
                Yenile
              </Button>
            </div>
            {(createExport.error || retryExport.error) && (
              <p role="alert">{(createExport.error ?? retryExport.error)?.message}</p>
            )}
            {exportsQuery.data?.map(job => (
              <article key={job.id}>
                <h3>ZIP · {EXPORT_STATUS_LABELS[job.status] ?? job.status}</h3>
                <small>
                  {new Date(job.createdAt).toLocaleString('tr-TR')} · Deneme: {job.attempts}/{job.maxAttempts}
                  {job.sizeBytes ? ` · ${Math.round(job.sizeBytes / 1024)} KB` : ''}
                  {` · Son indirme: ${new Date(job.expiresAt).toLocaleString('tr-TR')}`}
                </small>
                {job.errorDetail && <p role="alert">{job.errorDetail}</p>}
                {job.status === 'READY' && (
                  <Button onClick={() => void downloadWithAuth(`/data-portability/exports/${job.id}/download`, job.fileName ?? `freightos-${job.id}.zip`)}>
                    ZIP İndir
                  </Button>
                )}
                {job.status === 'FAILED' && job.attempts < job.maxAttempts && (
                  <Button className="secondary" onClick={() => retryExport.mutate(job.id)}>
                    Tekrar Dene
                  </Button>
                )}
              </article>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
