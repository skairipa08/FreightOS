# FreightOS Gerçek Medya Lisans ve Gizlilik Manifesti (`MEDIA_MANIFEST.md`)

**Politika:** Yapay zekâ ile üretilmiş fotoğraflar, videolar ve sentetik insan görselleri FreightOS kamusal web sitesinde ve demolarında **yasaktır**. Kullanılan tüm stok medya ticari kullanıma izin veren, doğrulanmış gerçek kaynaklardan alınmış ve tam çözünürlükte incelenmiştir.

> **Not:** Stok fotoğraflar gerçek FreightOS müşterilerini, tesislerini veya filolarını temsil etmez.

## Onaylanmış Yerel Varlıklar

| Yerel Dosya | Kaynak ve Kimlik | Lisans | İndirme Tarihi | Gizlilik / Marka İncelemesi | Uygulanan İşlemler |
|---|---|---|---|---|---|
| `apps/web/public/visuals/logistics-docks-{640,1024,1536}.webp` | [Unsplash `photo-1565891741441-64926e441838`](https://images.unsplash.com/photo-1565891741441-64926e441838) — Kuşbakışı lojistik depo ve yükleme rampaları | Unsplash License (ticari kullanım serbest) | 2026-12-30 | Tanınabilir insan yüzü yok; okunabilir plaka yok; belirgin üçüncü taraf marka/logo yok. Tam çözünürlükte doğrulandı. | Endüstriyel grafit tonlama (`color=0.72`, `contrast=1.08`, `brightness=0.84`), 640/1024/1536 px WebP (`q=82`). |
| `apps/web/public/visuals/logistics-warehouse-1024.webp` | [Unsplash `photo-1587293852726-70cdb56c2866`](https://images.unsplash.com/photo-1587293852726-70cdb56c2866) — Koyu tonlu yüksek raflı lojistik deposu | Unsplash License (ticari kullanım serbest) | 2026-12-30 | Tanınabilir insan yüzü yok; plaka yok; ticari logo belirginliği yok. Tam çözünürlükte doğrulandı. | Hafif kontrast/doygunluk ayarı (`color=0.78`, `contrast=1.06`), 1024 px WebP (`q=82`). |
| `apps/web/public/visuals/fleet-yard-{640,1024}.webp` | [Unsplash `photo-1492168732976-2676c584c675`](https://images.unsplash.com/photo-1492168732976-2676c584c675) — Kuşbakışı dorse park alanı | Unsplash License (ticari kullanım serbest) | 2026-12-30 | Sol kenardaki markalı dorse (`Eddie Stobart` / `MS 197`) **kırpılarak tamamen çıkarıldı**. Yüz veya okunabilir plaka yok. | Kırpma (`x: 42%..98%, y: 16%..72%`), soğuk endüstriyel tonlama, 640/1024 px WebP (`q=82`). |

## Reddedilen ve Silinen Adaylar

- `photo-1519003722824-194d4455a60c`: **REDDEDİLDİ** — Okunabilir plaka (`JP-53-45`) ve üçüncü taraf alan adı (`www.granotrade.cl`).
- `photo-1601584115197-04ecc0da31d7`: **REDDEDİLDİ** — Okunabilir plaka (`PRG-6959`) ve belirgin `SCANIA` / `COMELLI` markalaması.
- Eski `freight-highway-{640,1024,1536}.webp` ve `freight-terminal.webp`: **KALDIRILDI** — Sprint 04.5'te OpenAI ImageGen ile üretilmiş yapay zekâ görselleri oldukları tespit edildi ve gerçek fotoğraflarla değiştirildi.
- Eski `europe-natural-earth.webp`: **KALDIRILDI** — Sahte/şematik Avrupa koridor arka planı gerçek MapLibre + PMTiles vektör haritayla değiştirildiği için çalışma zamanı yolundan çıkarıldı.

## İncelenen Pexels Video Referansları

Pexels API anahtarı bulunmadığından ve doğrudan indirme yolu Cloudflare/404 yanıtı verdiğinden Pexels video dosyaları (`20654633`, `20654635`, `5171156`) **yerel olarak gömülmedi** (`BLOCKED_EXTERNAL_MEDIA_DOWNLOAD`). Görsel deneyim yüksek çözünürlüklü, gizlilik denetimli yerel WebP fotoğraflarla ve canlı etkileşimli MapLibre/Valhalla haritasıyla sunulmaktadır.
