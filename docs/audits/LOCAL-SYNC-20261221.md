# FreightOS · LOCAL-SYNC-20261221 — Yerel Windows Başlatıcı ve Çalışma Ortamı Doğrulaması

**Tarih:** 2026-12-21  
**Kanonik çalışma ağacı:** `D:\FreightOS` (`main @484ba73e5bbc0b28848c4d40538d1649c49a0d54`)  
**Dallar / İlgili PR'lar:** Sprint 01 [PR #44](https://github.com/skairipa08/FreightOS/pull/44) · Sprint 01-FIX [PR #45](https://github.com/skairipa08/FreightOS/pull/45)  
**Yayın kapısı:** `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**  
**Kapsam:** Ürün kodu değiştirilmedi; yerel değişiklikler (`AGENT_HANDOFF.md`, izlenmeyen klasörler) ve veritabanı korundu.

---

## 1. Başlatıcı ve Güncelleme Akışı İncelemesi

| Dosya | Rol | Doğrulanan Davranış |
|---|---|---|
| `START_FREIGHTOS.cmd` | Geliştirme başlatıcısı | `infrastructure\windows-dev.ps1 start` çağırır (yoksa `preview\launcher.ps1`). |
| `STOP_FREIGHTOS.cmd` | Güvenli durdurma | Yalnızca kendi PID + `--title=freightos-<token>` + `CreationDate` eşleşen süreçleri kapatır (`Test-OwnedServer`). |
| `UPDATE_FREIGHTOS.cmd` | Önizleme güncellemesi | `%LOCALAPPDATA%\FreightOSPreview` masaüstü önizlemesi için `preview\launcher.ps1 update` çalıştırır (`D:\FreightOS` geliştirme ağacından ayrıdır). |
| `infrastructure\windows-dev.ps1` | Yerel geliştirme orkestrasyonu | Lock dosyası, yanlış worktree engeli (`FREIGHTOS_EXPECTED_BRANCH`), port çakışma koruması (`3000`/`3001`), PG17 başlatma, `db:migrate`, `turbo build --filter=api... --force`, katalog seed, watch derleyiciler, API (`3001`) ve Next.js (`3000`) hazırlık kontrolleri. |

---

## 2. Gerçek Ortam Doğrulama Sonuçları (`D:\FreightOS`)

| Bileşen | Durum | Kanıt / Not |
|---|---|---|
| Yerel dosyalar | **KORUNDU** | `M AGENT_HANDOFF.md` ve izlenmeyen klasörler (`freightos anti hellium sprint/`, `kaynaklar/...`) silinmedi veya ezilmedi. (`next dev` çalıştığı için `M apps/web/next-env.d.ts` oluştu.) |
| Native PostgreSQL 17 | **PASS** | `%LOCALAPPDATA%\FreightOS\PostgreSQL17` (`127.0.0.1:5433/freightos`) `windows-dev.ps1` tarafından başlatıldı. |
| Prisma Migration | **PASS** | `32 migrations found in prisma/migrations — No pending migrations to apply.` |
| Build (`api...`) | **PASS** | `6/6` paket `23.334s` içinde derlendi (`@freightos/contracts`, `cpie`, `documents`, `routing`, `matching`, `api`). |
| Başlatıcı hazırlık kontrolü | **PASS** | `http://localhost:3000 ready. Logs: D:\FreightOS\.data\windows-dev` — `/api/v1/health`, `/api/v1/ready` ve `GET / 200 in 517ms` (`main @484ba73e5bbc0b28848c4d40538d1649c49a0d54`). |
| `.env` anahtarları (değerler gizli) | **DOĞRULANDI** | `DATABASE_URL`, `TEST_DATABASE_URL`, `DEV_SEED_PASSWORD`, `DB_PASSWORD`, `TEST_DB_PASSWORD`, `SWAGGER_ENABLED`. `LIVE_DATA_PRODUCTION_GATE` tanımlı değil (varsayılan `false`). `CUSTOM_ROUTING_BASE_URL` ve ticari anahtarlar yok. |
| Docker Desktop / Valhalla (`8002`) | **OFFLINE** | `open //./pipe/dockerDesktopLinuxEngine: Sistem belirtilen dosyayı bulamıyor.` — Docker Linux motoru çalışmıyor. |
| Otomatik kabuk sonrası süreç kalıcılığı | **NOT** | Ajan komut kabuğu (`run_command`) bittiğinde Windows Job Object alt süreçleri sonlandırdı; kalıcı kullanım için kullanıcı `D:\FreightOS\START_FREIGHTOS.cmd` komutunu doğrudan çalıştırmalıdır. |

---

## 3. Geri Alma ve Kuru Çalıştırma (Rollback / Dry-Run) Notları

- **Kod geri alma referansı:** `backup/main-pre-consolidation-20261220` / tag `pre-main-consolidation-20261220` (`065dfd6`).
- **Yalnızca başlatıcıyı durdurma (DB korunur):** `D:\FreightOS\STOP_FREIGHTOS.cmd`.
- **Onaylı PR sonrası yerel güncelleme (elle):**
  1. `git -C D:\FreightOS status` ile yerel değişiklikleri kontrol edin.
  2. `git -C D:\FreightOS pull --ff-only origin main` (yalnızca onaylı merge sonrası).
  3. `D:\FreightOS\START_FREIGHTOS.cmd` ile migration + build + sağlık kontrolünü çalıştırın.

---

## 4. Kalan Önkoşullar ve Riskler

1. **Docker Valhalla (`8002`):** Yerel kamyon rotası sorguları için Docker Desktop Linux motoru başlatılmalı ve `.env` içine `CUSTOM_ROUTING_BASE_URL` tanımlanmalıdır.
2. **Canlı HTTP smoke-test (login/dashboard/routing/CPIE):** Kalıcı kullanıcı kabuğunda `START_FREIGHTOS.cmd` çalıştırıldıktan sonra tarayıcıda `http://localhost:3000/app/overview` üzerinden doğrulanmalıdır.
3. **Sprint 01-FIX PR #45:** `main` dalına onay sonrası birleştirildiğinde `D:\FreightOS` yeniden çekilip başlatılmalıdır.
4. **Ticari yayın kapıları:** `LIVE_DATA_PRODUCTION_GATE=false`, dış API anahtarları (`HERE`, `PTV`, `TOMTOM`, Open-Meteo) ve hukuki onaylar hâlâ kapalıdır (**NO-GO**).
