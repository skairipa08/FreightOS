# FreightOS · Ortak Skill ve Kaynak Kütüphanesi Envanteri

**Son güncelleme:** 2026-12-11 (Backend & Engineering Skill Expansion)  
**Kapsam:** Codex ve Antigravity ortak skill/kaynak kütüphanesi envanteri, uyumluluk değerlendirmesi, çakışma/örtüşme analizi ve Sprint 08 hazırlık durumu.  
**Kısıt:** Mevcut 44 kaynak reposu ve 9 proje skill'i korundu. Yalnızca kullanıcı onayıyla seçilmiş 6 kaynak repo `.agents/sources/` altına indirildi ve 19 harici + 1 yerel skill `.agents/skills/` altına eklendi. İncelenmemiş script, hook veya ikili dosya çalıştırılmadı.

---

## 1. Dizin Erişilebilirlik Özeti

| Dizin | Durum | İçerik Özeti | Antigravity Algılaması | Codex Algılaması |
|---|---|---|---|---|
| `D:\FreightOS\.agents\skills` | Erişilebilir (Mevcut) | **29** proje seviyesi skill (9 mevcut + 19 yeni + 1 FreightOS yerel) | **Otomatik algılanır** (proje `.agents/skills/`) | **Otomatik algılanır** (proje `.agents/skills/`) |
| `D:\FreightOS\.agents\sources` | Erişilebilir (Mevcut) | **50** GitHub kaynak kopyası (44 mevcut + 6 yeni sığ klon) | **Yalnızca dosya** (otomatik algılanmaz) | **Yalnızca dosya** (otomatik algılanmaz) |
| `%USERPROFILE%\.agents\skills` | Erişilebilir (Mevcut) | 6 kullanıcı seviyesi skill | **Yalnızca dosya** (otomatik algılanmaz) | Kısmi / Cursor-Codex odaklı |
| `%USERPROFILE%\.codex\skills` | Erişilebilir (Mevcut) | 1 kullanıcı skill'i (`etsy-seller`) + `.system` (6 sistem skill'i) | **Yalnızca dosya** (otomatik algılanmaz) | **Otomatik algılanır** (Codex `$CODEX_HOME/skills`) |
| `%USERPROFILE%\.gemini\config\skills` | **Mevcut değil** | — | Antigravity yerleşik skill'leri `antigravity\builtin\skills` altından yükler | Algılanmaz |

> **Önemli uyumluluk notu:** Antigravity'nin yeni oturumda otomatik keşfettiği skill listesi oturum başlangıcında yüklenir; bu nedenle bu oturumda eklenen 20 yeni skill'in Antigravity tarafından otomatik algılanması bir sonraki yeni oturumda aktifleşir, mevcut oturumda ise doğrudan dosya olarak okunabilirler. Codex ise proje `.agents/skills/` altındaki tüm geçerli `SKILL.md` dizinlerini proje seviyesinde otomatik keşfeder.

---

## 2. Proje Seviyesi Skill Envanteri (`D:\FreightOS\.agents\skills` — 29 Skill)

### 2.1 Mevcut Frontend & UI/UX Skill'leri (9 Adet — Korundu)

| Adı | Kaynak Reposu | Kurulum Konumu | Sürüm / Kaynak Commit | Lisans | Kullanım Amacı | Antigravity / Codex | Bağımlılıklar & Risk |
|---|---|---|---|---|---|---|---|
| `animate` | `emilkowalski/skills` | `.agents/skills/animate` | `f2a50de` | MIT | UI animasyonu tasarımı ve uygulaması | Otomatik algılanır / Tam uyumlu | Yok; düşük risk |
| `design-taste-frontend` | `Leonxlnx/taste-skill` (uyarlama) | `.agents/skills/design-taste-frontend` | `952435f` | MIT | Özgün, abartısız ürün/pazarlama web arayüzü | Otomatik algılanır / Tam uyumlu | Claude Stop hook çıkarılmış; düşük risk |
| `fixing-motion-performance` | `ibelick/skills` | `.agents/skills/fixing-motion-performance` | `aa3806d` | MIT | Animasyon performans ve compositor denetimi | Otomatik algılanır / Tam uyumlu | Yok; düşük risk |
| `frontend-design` | `anthropics/skills` | `.agents/skills/frontend-design` | `c82f95b` | Apache-2.0 | Görsel yön, tipografi ve yerleşim (`AGENTS.md` zorunlu) | Otomatik algılanır / Tam uyumlu | Yok; düşük risk |
| `impeccable` | `pbakaus/impeccable` | `.agents/skills/impeccable` | Skill `4.13.1`, motor `0.1.35`, `4b8d0ee` | Apache-2.0 | Frontend tasarım, eleştiri ve erişilebilirlik denetimi | Otomatik algılanır / Tam uyumlu | CLI ikili indirir (**orta risk**, çalıştırılmadı) |
| `interface-design` | `dammyjay93/interface-design` | `.agents/skills/interface-design` | `2f9be32` | MIT | Dashboard, tablo ve ürün arayüzü zanaatı | Otomatik algılanır / Tam uyumlu | Yok; düşük risk |
| `react-best-practices` | `vercel-labs/agent-skills` | `.agents/skills/react-best-practices` | `1.0.0`, `5a37a63` | MIT | React & Next.js performans optimizasyonu (70 kural) | Otomatik algılanır / Tam uyumlu | Yok; düşük risk |
| `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | `.agents/skills/ui-ux-pro-max` | `e052565` | MIT | Aranabilir yerel UI/UX tasarım zekâsı (92 dosya) | Otomatik algılanır / Tam uyumlu | Python 3 CLI (ağ çağrısı yok); düşük–orta risk |
| `web-design-guidelines` | `vercel-labs/agent-skills` | `.agents/skills/web-design-guidelines` | `1.1.0`, `5a37a63` | **Belirsiz** (`unknown`) | Web Interface Guidelines uyumluluk denetimi | Otomatik algılanır / Tam uyumlu | Yok; upstream lisans incelemesi açık |

### 2.2 Yeni Kurulan Backend & Mühendislik Skill'leri (19 Harici + 1 Yerel = 20 Adet)

| Adı | Kaynak Reposu | Kurulum Konumu | Sürüm / Kaynak Commit | Lisans | Görev Alanı | Uyumluluk & Bağımlılıklar | Güvenlik & Örtüşme Notu |
|---|---|---|---|---|---|---|---|
| `test-driven-development` | `obra/superpowers` | `.agents/skills/test-driven-development` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | TDD (RED-GREEN-REFACTOR) | Codex + Antigravity uyumlu; bağımlılık yok | `addyosmani` TDD yerine seçildi; script yok |
| `systematic-debugging` | `obra/superpowers` | `.agents/skills/systematic-debugging` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | Kök neden analizi ve hata ayıklama | Codex + Antigravity uyumlu | `find-polluter.sh` bash yardımcısı içerir (çalıştırılmadı, yalnızca POSIX shell) |
| `requesting-code-review` | `obra/superpowers` | `.agents/skills/requesting-code-review` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | İnceleme talep süreci ve kontrol | Codex + Antigravity uyumlu | Claude `Task` alt ajan aracı yerine Codex/Antigravity alt ajan (`invoke_subagent`) veya doğrudan diff incelemesi kullanılır |
| `receiving-code-review` | `obra/superpowers` | `.agents/skills/receiving-code-review` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | İnceleme geri bildirimlerini teknik doğrulama ile işleme | Codex + Antigravity uyumlu; bağımlılık yok | Düşük risk; script yok |
| `verification-before-completion` | `obra/superpowers` | `.agents/skills/verification-before-completion` | `22f0b463e7a5e579904dd6211a520321035526f7` | MIT | Teslim öncesi kanıtlı doğrulama | Codex + Antigravity uyumlu; bağımlılık yok | FreightOS `AGENTS.md` ve `AGENT_HANDOFF.md` test raporlama kuralıyla uyumlu |
| `nestjs` | `nestjs/agent-skills` | `.agents/skills/nestjs` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | NestJS modüler mimari ve temel kurallar | NestJS 12 için yazılmış; FreightOS **NestJS 11.2.12** ile uyumlu | `@nestjs/observe` önerisi FreightOS'ta kullanılmaz (izinsiz harici servis bağlantısı yasak) |
| `nestjs-auth` | `nestjs/agent-skills` | `.agents/skills/nestjs-auth` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | Kimlik doğrulama, guard ve yetkilendirme | NestJS 11.2.12 ile uyumlu; bağımlılık yok | FreightOS oturum çerezi + `X-Organization-Id` guard modeli korunur |
| `nestjs-data` | `nestjs/agent-skills` | `.agents/skills/nestjs-data` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | Veri erişim katmanı ve transaction sınırları | NestJS 11.2.12 ile uyumlu | Örneklerdeki TypeORM/Drizzle yerine FreightOS'ta **Prisma 6.19.3** kullanılır |
| `nestjs-feature` | `nestjs/agent-skills` | `.agents/skills/nestjs-feature` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | Modül, controller, DI, HTTP ve validation | NestJS 11.2.12 ile uyumlu | FreightOS'ta validation `class-validator` yerine **Zod `SchemaPipe`** ile yapılır |
| `nestjs-production` | `nestjs/agent-skills` | `.agents/skills/nestjs-production` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | Hata yönetimi, sağlık kontrolü, güvenlik sertleştirme | NestJS 11.2.12 ile uyumlu; bağımlılık yok | Düşük risk; script yok |
| `nestjs-testing` | `nestjs/agent-skills` | `.agents/skills/nestjs-testing` | `5e70f0b0b142d79a3da6004b0e6fd09fb8c260d9` | MIT | NestJS birim ve entegrasyon testi yaklaşımı | NestJS 11.2.12 ile uyumlu | FreightOS `node --test` + `supertest` kullanır (Vitest değil) |
| `prisma-client-api` | `prisma/skills` | `.agents/skills/prisma-client-api` | `7.9.1`, `8bc720f16102b3acce16e789c027f19b26492e87` | MIT | Prisma Client sorguları, filtreler, ilişkiler, `$transaction`, `$queryRaw` | FreightOS **Prisma 6.19.3** ile sorgu/transaction desenleri uyumlu | `constructor.md` v7 adapter sözdizimi içerir; FreightOS'ta mevcut Prisma 6 `DatabaseService` korunur |
| `supabase-postgres-best-practices` | `supabase/agent-skills` | `.agents/skills/supabase-postgres-best-practices` | `c9be0e931b7930f7d02126d04774d904c381e7d7` | MIT | PostgreSQL indeksler, kilitler, transaction ve sorgu performansı | PostgreSQL 17 + PostGIS 3.5 ile uyumlu; 36 dosya, script yok | **Supabase'e geçiş yapılmaz**; yalnızca genel PostgreSQL kuralları kullanılır |
| `api-and-interface-design` | `addyosmani/agent-skills` | `.agents/skills/api-and-interface-design` | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | API sözleşme tasarımı, sürümleme ve hata semantiği | Codex + Antigravity uyumlu; bağımlılık yok | `packages/contracts` Zod 4 + NestJS Swagger ile uyumlu |
| `security-and-hardening` | `addyosmani/agent-skills` | `.agents/skills/security-and-hardening` | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | Giriş doğrulama, yetki kontrolü, gizli veri ve OWASP sertleştirme | Codex + Antigravity uyumlu; bağımlılık yok | `nestjs-auth` / `nestjs-production` ile tamamlayıcıdır |
| `performance-optimization` | `addyosmani/agent-skills` | `.agents/skills/performance-optimization` | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | Backend/frontend darboğaz analizi ve ölçüm tabanlı optimizasyon | Codex + Antigravity uyumlu; bağımlılık yok | Frontend'de `react-best-practices` ile kısmen örtüşür; ölçüm öncesi optimizasyon yasağı ortaktır |
| `code-review-and-quality` | `addyosmani/agent-skills` | `.agents/skills/code-review-and-quality` | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | Kod kalitesi, bakım kolaylığı ve inceleme kontrol listesi | Codex + Antigravity uyumlu; bağımlılık yok | `requesting-code-review` ile örtüşür: `superpowers` süreci, `addyosmani` kalite kontrol listesini sağlar |
| `observability-and-instrumentation` | `addyosmani/agent-skills` | `.agents/skills/observability-and-instrumentation` | `57d90c8b288b6d87787e6451f24af6e095ef4488` | MIT | Yapısal loglama (`Pino`), izleme, metrikler ve sağlık kontrolleri | Codex + Antigravity uyumlu; bağımlılık yok | Düşük risk; script yok |
| `playwright-cli` | `microsoft/playwright-cli` | `.agents/skills/playwright-cli` | `9d4d8e9a9070b2cb3438e64477b2f2674f52bce0` | Apache-2.0 | Playwright E2E test yürütme, hata ayıklama, ağ taklidi, izleme | `npx playwright test` (`@playwright/test` 1.65.2) ile uyumlu | **CLI bağımlılığı:** `playwright-cli` etkileşimli tarayıcı komutları `@playwright/cli` paketini gerektirir (**kurulmadı**); yalnızca `npx playwright` test akışı mevcuttur |
| `freightos-algorithm-engineering` | FreightOS (yerel) | `.agents/skills/freightos-algorithm-engineering` | `0.1.0` | MIT (FreightOS proje içi) | Sprint 08+ deterministik eşleştirme, zaman çakışması, boş km, CPIE ekonomik değerlendirme ve test standardı | Codex + Antigravity tam uyumlu; bağımlılık yok | Ürün kararı değil mühendislik standardıdır; doğrulanmamış ağırlıklar taslaktır |

---

## 3. Atlanan, Hariç Tutulan ve Karantinaya Alınan Öğeler

- **Superpowers (`obra/superpowers`):** Otomatik ajan orkestrasyonu, hook mekanizmaları, `using-superpowers`, `subagent-driven-development`, `using-git-worktrees`, `finishing-a-development-branch`, `writing-plans`, `executing-plans`, `brainstorming`, `writing-skills`, `diagnosing-superpowers`, `dispatching-parallel-agents` skill'leri **kurulmadı** (FreightOS `AGENTS.md` ve `AGENT_HANDOFF.md` protokolü önceliklidir). `systematic-debugging/find-polluter.sh` çalıştırılmadı.
- **Prisma (`prisma/skills`):** `prisma-cli` (yalnızca Prisma ORM 7), `prisma-orm-setup` (Prisma 8 varsayılanı), `prisma-database-setup` (kullanımdan kaldırılmış), `prisma-postgres`, `prisma-postgres-setup`, `prisma-postgres-upgrade`, `prisma-compute`, `prisma-upgrade-v7`, `prisma-mongodb-upgrade` ve `prisma-driver-adapter-implementation` **kurulmadı** (FreightOS **Prisma 6.19.3** kullanır ve Prisma Cloud kullanmaz).
- **Supabase (`supabase/agent-skills`):** `supabase` platform skill'i **kurulmadı** (FreightOS self-hosted PostgreSQL 17 + Prisma + NestJS kullanır).
- **Addy Osmani (`addyosmani/agent-skills`):** Seçilen 5 skill dışındaki 21 skill **kurulmadı**.
- **Playwright (`microsoft/playwright-cli`):** `.claude/skills/dev` **kurulmadı**; `@playwright/cli` npm paketi veya harici MCP sunucusu **kurulmadı**.
- **Kullanıcı düzeyi riskli/kapsam dışı skill'ler (dokunulmadı, proje dışındadır):** `%USERPROFILE%\.codex\skills\etsy-seller` (canlı SERP kazıma, FreightOS dışı) ve `%USERPROFILE%\.agents\skills\reverse-engineer-anything` (harici REA MCP sunucusu).

---

## 4. Çakışma ve Öncelik Kuralları

1. **Proje kuralları mutlak önceliklidir:** Herhangi bir skill talimatı `AGENTS.md` veya `AGENT_HANDOFF.md` ile çelişirse FreightOS proje kuralları uygulanır (ör. `nestjs` içindeki `@nestjs/observe` önerisi veya `prisma-client-api` içindeki v7 constructor örneği uygulanmaz).
2. **Örtüşen skill'lerin rol ayrımı:**
   - `requesting-code-review` (süreç/zamanlama) + `code-review-and-quality` (kalite kontrol listesi).
   - `react-best-practices` (React/Next.js özel kuralları) + `performance-optimization` (genel backend/algoritma ölçüm ve optimizasyon disiplini).
   - `nestjs-auth` / `nestjs-production` (NestJS yapılandırması) + `security-and-hardening` (genel OWASP/tehdit sertleştirme).
3. **Araç eşdeğerliği (Codex ↔ Antigravity):**
   - `requesting-code-review` içinde geçen Claude `Task` alt ajan çağrısı, Antigravity'de `invoke_subagent`, Codex'te alt ajan / doğrudan diff incelemesi ile eşdeğerdir.
   - `playwright-cli` içindeki `playwright-cli` alt komutları yerine, `@playwright/cli` kurulana kadar mevcut `pnpm test:e2e` (`npx playwright test`) kullanılır.
4. **Seçici yükleme:** Görevlerde tüm 29 skill birden yüklenmez; yalnızca görev alanıyla ilgili skill'ler seçilerek okunur.
