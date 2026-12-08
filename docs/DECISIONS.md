# Architecture decisions

- 2026-12-08: Keep the first sprint web only and use a pnpm monorepo.
- 2026-12-08: Store demo edits in localStorage. This makes the prototype functional without suggesting a backend exists.
- 2026-12-08: Use an abstract network diagram rather than route or tracking claims.
- 2026-12-08: Defer NestJS, maps, charts and shared packages until real contracts and datasets are defined.
- 2026-12-08: Keep third party design guidance as reviewed references; do not execute unreviewed installer scripts.
# Sprint 01 architecture decisions — 8 Aralık 2026

- `sprint/01-frontend-foundation` dalı, mevcut prototipin `e8585b3` başlangıç commit'inden ayrıldı. Üçüncü taraf kaynak kopyaları Git dışında kalır.
- Turborepo mevcut pnpm workspace üzerinde görevleri çalıştırır. Yalnızca kullanılan `design-tokens` paketi açıldı; boş API ve platform paketleri oluşturulmadı.
- TanStack Table 8.x seçildi. Kurulumda gelen 9.x API'si mevcut `useReactTable` entegrasyonu ile uyumsuzdu.
- Demo veri erişimi `FreightRepository` arayüzünün tarayıcı uygulamasına taşındı. REST geçişinde veri sahipliği, yetki ve sözleşme ayrıca tasarlanacak.
- Radix Dialog tabanlı panel, form ve komut paleti odak hapsetme, Escape ve odak iadesini yönetir. Motion yalnızca kullanıcıya bağlı geçişlerde kullanılır.
- Playwright, derlenmiş uygulamayı 3101 portunda başlatır. Geliştirme sunucusu ve `next build` aynı `.next` dizinini paylaşınca tarayıcı hidratasyonu bozulduğu için bu ayrım gereklidir.
