# Third-party inventory

## Kratos Lead Engine

| Bileşen veya kaynak | Sürüm ve lisans |
|---|---|
| Scrapy, Protego | 2.20.0 ve 0.7.0 · BSD-3-Clause |
| psycopg ve psycopg-binary | 3.3.10 · LGPL-3.0-only |
| Streamlit | 1.68.0 · Apache-2.0 |
| openpyxl | 3.1.5 · MIT |
| Crawl4AI ve Playwright | 0.9.6 ve 1.66.1 · Apache-2.0, yetkili HTML aktarımı için isteğe bağlı |
| Türkiye kurumsal iletişim kaynakları | Şirketlerin yayımladığı iletişim sayfaları ve Türk oda/OSB/derneklerinin sunduğu firma indirmeleri. Yayıncı bağlantısı ve kontrol tarihi yerel kayıtta tutulur. |

Paket lisansları kurulu dağıtım meta verisinden kontrol edildi. Uygulamanın bağımlılıkları ve sürümleri değişmedi. Yerel PDF ve eski Excel kaynaklarını okumak için mevcut analiz ortamı kullanıldı. Yayıncı dosyaları ve aday listeleri yerel çalışma alanında saklanır. [UTİKAD üye listesi](https://www.utikad.org.tr/UTIKAD-Uye-Listesi) · [Bursa OSB üye listesi](https://www.bosb.org.tr/bosb-firma-0-uye_firmalar.html)

## Sprint 03

Yeni bileşenler paket meta verisi, kilit dosyası ve referans proje lisansları üzerinden kontrol edildi.

| Bileşen | Sürüm ve lisans |
|---|---|
| NestJS Common, Core, Platform Express | 11.2.12 · MIT |
| NestJS Swagger / Swagger UI | 11.4.8 / 5.34.1 · MIT / Apache-2.0 |
| Prisma CLI, Client | 6.19.3 · Apache-2.0 |
| PostgreSQL, PostGIS | Yerelde PostgreSQL 17.12, Compose hedefi PostgreSQL 17 ve PostGIS 3.5 · PostgreSQL License / GPL-2.0-or-later |
| Docker Compose | Yerel CLI 5.8.1 · Apache-2.0 |
| TanStack React Query | 5.108.7 · MIT |
| Argon2, Express, express-rate-limit, Helmet | 0.45.2, 5.3.0, 8.7.5, 8.3.1 · MIT |
| Pino, Supertest | 10.4.0, 7.3.2 · MIT |
| RxJS, reflect-metadata | 7.8.2, 0.2.2 · Apache-2.0 |
| Zod, iso-3166-1, currency-codes | 4.6.7, 2.1.1, 2.2.0 · MIT |
| TypeScript ESLint | 8.75.0 · MIT |
| Effect, deepmerge-ts | 3.22.1, 8.0.2 · MIT, BSD-3-Clause |

`pnpm licenses list --json` kontrol edildi. İki Prisma yapılandırma bağımlılığı için pnpm override uygulandı. Son `pnpm audit --audit-level moderate` bilinen açık bildirmedi. Docker imajı uygulama paketine gömülmez. İmaj, PostgreSQL/PostGIS ikilileri veya başka bağımlılıklar dağıtılacaksa ilgili lisans metinleri, kaynak sağlama yükümlülükleri ve bildirimler dağıtım kapsamında değerlendirilir.

Kaynaklar [NestJS](https://github.com/nestjs/nest), [Prisma](https://github.com/prisma/prisma), [PostgreSQL](https://github.com/postgres/postgres), [PostGIS](https://github.com/postgis/postgis), [Docker Compose](https://github.com/docker/compose), [Swagger UI](https://github.com/swagger-api/swagger-ui), [Supertest](https://github.com/ladjs/supertest), [TanStack Query](https://github.com/TanStack/query) ve [Pino](https://github.com/pinojs/pino).

Runtime and build packages are declared in `apps/web/package.json`; installed versions are locked in `pnpm-lock.yaml`. Verify each installed package's bundled license before distribution.

| Dependency/reference | Use | License status |
|---|---|---|
| Next.js, React, ESLint, Zod | Framework, tooling and demo validation | MIT package metadata |
| TypeScript | Type checking | Apache-2.0 package metadata |
| Lucide React | Icons | ISC package metadata |
| Tailwind CSS, @tailwindcss/postcss | Web styles | MIT; check bundled transitive notices before distribution |
| @radix-ui/react-dialog | Accessible dialog primitive | MIT package metadata |
| TanStack React Table, Motion, Turborepo, Playwright, axe-core | Table, motion, build and tests | MIT package metadata |
| Fontsource: DM Sans, Space Grotesk | Locally hosted web typography | OFL-1.1 font metadata; no Google Fonts runtime request |
| clsx, tailwind-merge | UI class composition | MIT package metadata |
| Anthropic frontend-design | Reviewed skill reference | Apache-2.0 per upstream license |
| UI UX Pro Max | Reviewed skill reference | MIT per upstream license |

No third-party component source or proprietary design assets were copied.

`pnpm licenses list --json` was run on 8 December 2026; transitive packages include multiple SPDX categories. `pnpm audit --audit-level moderate` reported no known vulnerabilities. These checks do not replace a release-specific notice and dependency review. The nine project skills and 44 sparse source checkouts remain references; no code was imported from those checkouts.

Sprint 02 introduced no new runtime library or external image asset. The SVG corridor and layout code are authored in this repository. Actual demo screenshots are local project output, not third-party media. Motion and Lucide remain the only source families used for the new interactive presentation. No code was copied from the 44 local reference repositories. MapLibre and third-party tile data were deliberately not added; geographic data attribution therefore does not apply to the current schematic.

See [SOURCE_INSTALLATION.md](SOURCE_INSTALLATION.md) for the complete external source and skill installation record. GitHub API license metadata is not a substitute for reviewing the license of code selected for use.
