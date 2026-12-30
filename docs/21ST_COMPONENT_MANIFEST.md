# FreightOS 21st.dev Bileşen Kaynağı Manifesti (`21ST_COMPONENT_MANIFEST.md`)

Tasarım araştırması ve bileşen entegrasyonu **21st.dev MCP** üzerinden gerçekleştirilmiştir. Hiçbir harici şirketin markası, metni veya tescilli medyası kopyalanmamıştır.

## İncelenen Referans Siteler ve Bölümler

- `https://21st.dev/community/sites?site=linear.app&section=02-section` — Ürün geliştirme / karanlık endüstriyel tipografi ve hiyerarşi
- `https://21st.dev/community/sites?site=railway.com&section=02-section` — Bağlı sistem akış çizgisi ve operasyonel görünüm
- `https://21st.dev/community/sites?site=railway.com&section=06-section` — İş akışı ve katmanlı önizleme yapısı
- `https://21st.dev/community/sites?site=directus.com&section=02-section` — Platform hero kompozisyonu
- `https://21st.dev/community/sites?site=axiom.co&section=02-section` — Makine/operasyon verisi hero kontrastı
- `https://21st.dev/community/sites?site=temporal.io&section=02-section` — Teknik güven ve yapılandırılmış grid
- Kurucu referansları: Modal, E2B, Linear, Railway, Uizard, Whop, Samsara, Datatruck (`Industrial Intelligence` sanat yönetimi).

## Gerçekte Entegre Edilen 21st.dev Bileşenleri

| Bileşen | 21st.dev Kaynak URL | Yazar / Lisans | Hedef Dosya | Yapılan Uyarlamalar |
|---|---|---|---|---|
| **Header 3** (`id: 8971`) | https://21st.dev/@shaban/components/header-3 | Efferd / 21st Community (MIT uyumlu açık paylaşım) | `apps/web/src/components/site-header.tsx` | Sabit üst çubuk, kaydırmada koyu grafit bulanıklaşma (`#0C1013`), erişilebilir açılır mega-menü (`Platform` / `Çözümler` / `Kurumsal`), mobil çekmece (`portal` + ESC kapatma + focus görünürlüğü), TR/EN/DE tam yerelleştirme ve FreightOS marka token'ları (`--fos-*`). |
| **Transition Panel** (`id: 1649`) | https://21st.dev/@ibelick/components/transition-panel | Motion Primitives (`ibelick`) / MIT | `apps/web/src/components/ui/transition-panel.tsx` | Projede zaten kurulu olan `motion` v15 (`motion/react`) paketine uyarlandı (yeni `framer-motion` bağımlılığı eklenmedi!). `prefers-reduced-motion` uyumlu hale getirildi. Ana sayfa **Rol Seçici** (`Filo Operatörü`, `Bireysel Taşıyıcı`, `Yük Gönderici`, `Sürücü`) ve **Ürün Önizleme** sekmelerinde kullanıldı. |

## Güvenlik ve Bağımlılık Uyumluluğu

- Yeni harici npm bağımlılığı eklenmedi (`motion` v15, `lucide-react`, `clsx`, `tailwind-merge` mevcuttu).
- Tüm harici kod React/Next.js 16 strict TypeScript kurallarına göre yeniden yazıldı; `dangerouslySetInnerHTML`, harici script veya uzaktan görsel URL'i eklenmedi.
- Klavye erişilebilirliği (`aria-expanded`, `aria-controls`, `role="tablist"`, `Escape` ile kapatma) ve `prefers-reduced-motion` doğrulandı.
