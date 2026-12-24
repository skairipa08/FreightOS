import { useState } from 'react';
import { sum, type Flow } from './data';

export function Intelligence({
  rows,
  asOf,
  select,
  org,
  demo,
}: {
  rows: Flow[];
  asOf: string;
  select: (s: string) => void;
  org: string;
  demo: boolean;
}) {
  const [message, setMessage] = useState('');
  const monthly = new Map<string, Flow[]>();
  for (const row of rows) {
    const key = row.bucket.slice(0, 7);
    if (!monthly.has(key)) monthly.set(key, []);
    monthly.get(key)!.push(row);
  }
  const months = [...monthly.keys()].sort();
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const completed = months.filter((k) => k < asOf.slice(0, 7));
  const max = Math.max(1, ...completed.map((k) => sum(monthly.get(k)!)));
  const last = completed.at(-1);
  const peak = completed.find((k) => sum(monthly.get(k)!) === max);
  const prior =
    last && monthly.get(String(Number(last.slice(0, 4)) - 1) + last.slice(4));
  const yoy =
    prior && last
      ? ((sum(monthly.get(last)!) / sum(prior) - 1) * 100).toFixed(1) + '%'
      : 'UNAVAILABLE';
  const kinds = [
    'Metal',
    'Tahıl',
    'Tekstil',
    'Yaş meyve ve sebze',
    'Bilinmeyen',
  ];
  return (
    <>
      <p>
        Mevsimsellik · tüm dönemler{' '}
        <b>{peak ? 'Zirve ' + peak : 'UNAVAILABLE'}</b>
      </p>
      {years.map((y) => (
        <div key={y} className="season">
          <small>{y}</small>
          {Array.from({ length: 12 }, (_, i) => {
            const m = y + '-' + String(i + 1).padStart(2, '0');
            const n = sum(monthly.get(m) ?? []);
            return (
              <button
                key={m}
                title={m + ' · ' + (n || 'UNAVAILABLE')}
                disabled={!n}
                style={{
                  background:
                    'rgba(24,189,146,' + Math.min(0.7, (0.7 * n) / max) + ')',
                }}
                onClick={() => select(m + '-01')}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      ))}
      <p>
        {last} · Önceki yıla göre<b>{yoy}</b>
      </p>
      <p>
        Gözlenen ilanlar · güven sınırlı <b>n = {sum(rows)}</b>
      </p>
      {!demo && (
        <details>
          <summary>Kategori sözlüğü · inceleme</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              try {
                const response = await fetch('/api/v1/admin/dictionary', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Organization-Id': org,
                  },
                  body: JSON.stringify(values),
                });
                if (!response.ok) throw Error();
                setMessage('Kaydedildi. Sonraki yenilemede uygulanır.');
              } catch {
                setMessage(
                  'Kaydedilemedi. Yetkinizi ve MFA durumunu kontrol edin.',
                );
              }
            }}
          >
            <input
              name="category"
              aria-label="Kaynak kategori"
              placeholder="Kaynak kategori"
              maxLength={50}
              required
            />
            <select name="product" aria-label="Düzeltilmiş ürün">
              {kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <button>İnceledim ve uygula</button>
            <p role="status">{message}</p>
          </form>
        </details>
      )}
    </>
  );
}
