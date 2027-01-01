# FreightOS · Ajan koordinasyonu ve devir

## Güncel çalışma durumu

2027-01-02T01:41:00+03:00 · Antigravity · ZARVEKT-INTELLIGENCE-SCALE-01 · `PAUSED` (verified Wave 2 checkpoint) · `D:/FreightOS-Worktrees/zarvekt-intel-wave2` · `feat/zarvekt-intel-wave2` (base `fb0009c`, code checkpoint `36fe449` + this handoff commit; local only, not yet pushed). **Verified at this checkpoint:** `corepack pnpm build` **7/7 PASS**, `corepack pnpm typecheck` **12/12 PASS**, `cpie-decision-intelligence.unit.test.js` + `matching-decision-intelligence.unit.test.js` **12/12 PASS**, `cpie-calibration-lifecycle.integration.test.js` **PASS** (exit 0 on `127.0.0.1:55452/freightos_test`). **Not yet run on Wave 2:** `lint`, `check:i18n`, full unit/integration suites, Playwright E2E, `semgrep`, PR creation. **Open CI-green PR stack:** PR #103 (`dba557c`, `main`), PR #105 (`622174e`, `main`), PR #107 (`640c8d2`, `main`, Wave 0 F1-F9), PR #108 (`11c3f01`, base `feat/zarvekt-intel-wave0`, Wave 1 2027 KGM/YİD). **Approved specs ready:** `WAVE3_SPEC.md`, `WAVE4_SPEC.md`, `WAVE5_SPEC.md`. **Active isolated DBs:** `zarvekt-intel-db` (`55451`), `zarvekt-intel-db-test` (`55452`). Main repo (`d:/FreightOS`, `3000`/`3001`) and Valhalla (`127.0.0.1:8077`) untouched. **Step-by-step resume:** (1) Wave 2 final validation (`lint`, `check:i18n`, full `test`/`test:integration`, `semgrep`) + push & PR against `feat/zarvekt-intel-wave1`; (2) Wave 3; (3) Wave 4; (4) Wave 5; (5) Wave 6 reserve queue. Production **NO-GO**, `LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`, `TR-ONLY-01`, `ZARVEKT`, `QUOTA_MONITORING_UNSUPPORTED`.

## Previous sprint

2027-01-01T11:15:00+03:00 · Antigravity · ZARVEKT-DEEP-HARDENING-01 · `REVIEW_REQUIRED` · `D:/FreightOS-Worktrees/zarvekt-deep-hardening-01` · `feat/zarvekt-deep-hardening-01` (initial baseline `8415ee9`, rebased onto `5b94978` PR #104; code commits `594c8ad`, `58599bd`, `4ef983c`, `71699e8`, `2764245`). `QUOTA_MONITORING_UNSUPPORTED`. Completed WP1–WP8; closed 22 verified findings (`H-01..H-22`: 1 P0, 15 P1, 5 P2, 1 P3). Final validation: `build` 7/7, `typecheck` 12/12, `lint` PASS (`0` errors, `0` map violations), `check:i18n` PASS, `test` 3/3 + 317/317, `test:migration` PASS, `test:integration` PASS (32 suites), `test:e2e:backend` 17/17, `test-gates.py` 11/11, `semgrep` 0 findings; `test:e2e` 76 passed / 3 skipped / 1 env-only (`map-demo.spec.ts:79` expected `503` without `CUSTOM_ROUTING_BASE_URL`). Temp Docker DB containers removed. Report: `docs/audits/ZARVEKT_DEEP_HARDENING_01_REPORT.md`. Next: independent PR review & CI check (do not auto-merge). Production NO-GO, `LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`, `TR-ONLY-01`, `ZARVEKT`.

## Previous sprint

2026-12-31T15:20:00+03:00 · Antigravity · ZARVEKT-INFRA-CONSOLIDATION-01 · D:/FreightOS-Worktrees/zarvekt-infra-consolidation · feat/zarvekt-infra-consolidation (from 7add5ed). Audited PR #99 (5fe9ddd → 7add5ed) + local fe469b9 + main f51337b (FUEL-INTELLIGENCE-01 preserved). Enforced unique required FOS_INGRESS_PREFIX (/24: demo 172.30.251, staging 172.30.252, production 172.30.253, recovery-drill 172.30.250). Hardened compose.production.yaml + start-service.sh to fail closed NO-GO even without compose.no-go.yaml. Fixed tests/e2e/trust.spec.ts (/api/public-status 503). Production NO-GO, LIVE_DATA_PRODUCTION_GATE=false, TR-ONLY-01, ZARVEKT.

## Previous sprint

2026-12-31T15:05:00+03:00 · Antigravity · ZARVEKT-INFRA-CLOSURE · D:/FreightOS-Worktrees/zarvekt-edge · feat/zarvekt-public-edge (PR #99). Reconciled local fe469b9 + draft PR #99 (5fe9ddd) onto latest main f51337b (FUEL-INTELLIGENCE-01 preserved). Removed conflicting Caddyfile.zarvekt / .env.zarvekt.example / duplicate doc. Corrected branch-protection finding: repository ruleset 30139330 is active. Added per-page canonical URLs, private noindex layouts + proxy X-Robots-Tag, sanitized /api/public-status and /status.json, and cloudflare-dns-zarvekt.bind. Vulnerable Caddy v2.11.9 stays blocked from production release gate. Production NO-GO, LIVE_DATA_PRODUCTION_GATE=false, TR-ONLY-01, ZARVEKT.

## Previous sprint

| Alan | Değer |
|---|---|
| Aktif ajan | Antigravity |
| Model | Gemini Helium (High) |
| Aktif sprint | FUEL-INTELLIGENCE-01 (Türkiye yakıt zekâsı ve 6 denetim bulgusu kapanışı) |
| Aktif Git dalı | `feat/fuel-intelligence-01` |
| Başlangıç commit'i | `2573e82` (`origin/main`) |
| Son checkpoint commit'i | `feat/fuel-intelligence-01` PR ucu |
| Görev başlangıç zamanı | 2026-12-31T13:13:56+03:00 |
| Son güncelleme zamanı | 2026-12-31T13:22:00+03:00 |
| Görev durumu | `AVAILABLE` |
| Aktif çalışma alanı | `D:/FreightOS-Worktrees/fuel-intelligence-01` |
| Sonraki görev | PR `quality`/`security` CI yeşil geçince `main` dalına birleştir, final `main` CI sonucunu ve canlı önizlemeyi (`D:/FreightOS-Worktrees/main-preview`) güncel `main` üzerinden doğrula. Üretim **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam **yalnızca Türkiye (`TR-ONLY-01`)**, marka **ZARVEKT**. |

Saatleri saat dilimi ofsetiyle ISO 8601 biçiminde kaydet. Commit, kendi SHA değerini dosya içinde taşıyamaz. İlk kayıttaki checkpoint ifadesi, istenen commit başlığını sprint dalının geçmişinde çözer. Sonraki görevler başladığında doğrulanmış SHA'yı kaydet.

## Çalışma protokolü

1. Her yeni ajan oturumunun başlangıç talimatında şunu açıkça belirt: “Önce `AGENT_HANDOFF.md` dosyasının tamamını oku ve protokolü uygula.” Bazı ajanlar `AGENTS.md` dosyasını kendiliğinden okumayabilir.
2. Önceki görev kaydını, yarım işleri ve bilinen hataları incele. [Proje talimatlarını](AGENTS.md), [yol haritasını](docs/ROADMAP.md), [mimariyi](docs/ARCHITECTURE.md), [tasarım sistemini](DESIGN.md), özellik durumunu ve ilgili sprint raporlarını kontrol et. Her görev için `kaynaklar/` içindeki ilgili belgeleri oku. Ürün kapsamını envanter ve detaylı ürün ağacından doğrula.
3. Dalı, sprinti, çalışma ağacını, staged ve unstaged değişiklikleri, son commit'i, upstream farkını ve uzak dalın gerçek ucunu doğrula. PR tabanını ve son commit'in CI sonucunu da kontrol et. Doğrulanmış checkpoint'ten devam et ve tamamlanan işi gereksiz yere tekrarlama.
4. Çalışma ağacının serbest olduğunu doğrula. Eski bir durum kaydını otomatik geçersiz sayma. Git durumu, çalışma ağacı listesi ve önceki oturum bilgileriyle sahipliği kontrol et. Sahiplik belirsizse aynı ağaçta yazmadan önce durumu kaydet ve teyit et. İşe başladığında güncel durum tablosunu `IN_PROGRESS` yap ve ajan, dal, çalışma ağacı ile zamanları gir.
5. Kullanıcı onayı alarak sprint kapsamını değiştir. Önemli aşamalarda kapsamı denetle, checkpoint commit oluştur ve durum tablosunu güncelle.
6. Görev bitince veya kesilince güncel durum tablosunu ve kronolojik görev günlüğünü güncelle. İş güvenle devredilebiliyorsa `AVAILABLE` veya uygun diğer durumu kullan.

### Çalışma kilidi

Markdown'daki kayıt teknik bir eşzamanlılık kilidi değildir. İki ajan aynı çalışma ağacında eşzamanlı çalışamaz. Ayrı çalışma ağacı kullanılıyorsa ağaç, dal ve checkpoint açıkça kaydedilir.

| Durum | Anlamı |
|---|---|
| `AVAILABLE` | Çalışma devredilebilir. Yeni ajan doğrulamalardan sonra başlayabilir. |
| `IN_PROGRESS` | Kayıtlı ajan belirtilen çalışma ağacında aktif. |
| `PAUSED` | İş güvenli bir checkpoint'te durduruldu. |
| `BLOCKED` | Kayıtta belirtilen engel giderilene kadar ilgili iş bekliyor. |
| `REVIEW_REQUIRED` | İlerlemeden önce bağımsız inceleme gerekiyor. |

### Git güvenliği

- `main` dalını koru. Kurucu yetkisiyle (2026-12-31) zorunlu insan onayı (`required_approving_review_count: 0`) kalıcı olarak kaldırılmıştır; ancak `pull_request`, `non_fast_forward`, `deletion` ve zorunlu yeşil `quality`/`security` CI kontrolleri geçmeden `main` dalına birleştirme yapma. Force push yapma ve depo görünürlüğünü değiştirme.
- Başka ajanın veya kullanıcının değişikliklerini silme ya da ezme. Kontrolsüz `git reset --hard` veya `git clean` kullanma. Migration geçmişini keyfî olarak değiştirme.
- Gönderilecek commit aralığını ve dosyaları gizli bilgiler, gerçek veriler ve lisans bakımından denetle. [AGENTS.md](AGENTS.md) içindeki GitHub gönderim yetkisini uygula. Her gönderim için hedefi ve yetkiyi doğrula.
- Yerel ve uzak dal farkını kontrol et. Çakışmanın kaynağını, etkilenen dal veya dosyaları ve bekleyen kararı devir kaydına yaz. PR zincirini koru, her onaylı birleştirmeden sonra sıradaki PR tabanını ve Quality sonucunu yeniden doğrula.

### Mimari ve veri bütünlüğü

- pnpm/Turborepo monorepo, Next.js App Router ve React, NestJS modüler monolit, PostgreSQL/Prisma, Zod API sözleşmeleri, strict TypeScript, paylaşılan tasarım token'ları, test altyapısı ve TR/EN/DE desteğini koru. Önemli mimari değişiklikten önce kullanıcı onayı al ve ilgili teknik karar belgesini yaz.
- Oturum, organizasyon üyeliği, sunucu yetkileri ve taraf kapsamını koru. `X-Organization-Id` seçili kapsamı taşır. Sunucu üyeliği ve izinleri kendisi doğrular. Özel sorgu anahtarlarında kullanıcı ve şirket kapsamını, işlemlerde audit ve eşzamanlılık güvencelerini sürdür.
- `/app` kurgusal demo, ayrı sorgu istemcisi ve `sessionStorage` adaptörüyle çalışır. `/private-workspace` aynı origin `/api/v1` üzerinden özel sunucu verisi kullanır. Paylaşılan sunum bileşenleri bu sınırı korur. Demo için özel API'ye geri dönüş yolu açma. Temsili koridorları kamyon navigasyonu olarak gösterme.
- `@freightos/cpie` saf hesaplama çekirdeğini, Decimal kurallarını, sürümlü kaynak ve tahmin anlık görüntülerini, eksik maliyet kapsamı davranışını ve özel finans gizliliğini koru. Ortak katalogdaki kaynak, gözlem, teknik varyant ve kanıt düzeylerini ayrı tut.
- Şifre, API anahtarı, oturum tokenı, `.env` içeriği, gerçek müşteri verisi, kişisel bilgi veya gizli şirket finansı kaydetme. Belge yayımlanabilir içerik taşımalıdır. Gerçek veritabanını veya müşteri kaydını yetkisiz sıfırlama ya da silme. Denetim için izole veritabanı ve kurgusal kayıt kullan.

### Kesinti ve kayıt geçmişi

- Kota veya oturum kesintisi yaklaşırsa mümkünse güvenli checkpoint oluştur. Tamamlanan ve kalan işleri, çalışma ağacını, her testin sonucunu, gönderilmemiş commit'leri ve devam noktasını kaydet. Önemli aşamalarda güncelleme yaparak ani kesintide bilgi kaybını azalt.
- Yeni görev kayıtlarını dosyanın sonuna kronolojik olarak ekle. Önceki kayıtları silme veya üzerine yazma. Düzeltmeyi tarihli yeni bir not olarak ekle. Dosya büyüdüğünde eski ayrıntıları sprint raporu ve commit referansları içeren özetle arşivle, erişilebilir geçmişi koru. Sprint raporlarını, mimariyi ve yol haritasını kendi amaçları için kullanmaya devam et.

## Görev kaydı şablonu

Her teslim veya kesintide aşağıdaki yapıyla yeni kayıt ekle. Çalıştırılmayan testleri `Çalıştırılmadı` olarak kaydet.

```markdown
### Görev kaydı

- Tarih ve saat:
- Ajan:
- Model:
- Sprint:
- Görev:
- Başlangıç commit'i:
- Bitiş commit'i:
- Git dalı:
- Görev durumu:

#### Yapılan çalışmalar
#### Değiştirilen dosyalar
#### Mimari kararlar
#### Veritabanı değişiklikleri
#### Bağımlılıklar
#### Test sonuçları

- Build:
- Lint:
- Typecheck:
- Unit test:
- Integration test:
- E2E:
- Migration:
- Güvenlik kontrolü:

#### GitHub durumu

- Commit'ler:
- Push durumu:
- Pull request:
- CI sonucu:
- Gönderilmemiş değişiklikler:

#### Bilinen hatalar ve eksikler
#### Sonraki ajana devir notu
```

## Görev geçmişi

### Görev kaydı

- Tarih ve saat: 2026-12-11T12:25:09+03:00
- Ajan: Codex
- Model: GPT-6
- Sprint: 07.5 · Ürün deneyimi
- Görev: Çoklu ajan devir protokolünü oluşturma ve Sprint 08 öncesi kabul kanıtlarını kaydetme
- Başlangıç commit'i: `2dc8b063cdc3f55284cdaf74d45d50953d0c8671`
- Bitiş commit'i: `sprint/07.5-product-experience^{/^docs: establish multi-agent handoff protocol}`
- Git dalı: `sprint/07.5-product-experience`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

Devir protokolü, çalışma kilidi, görev şablonu ve Sprint 08 başlangıç koşulları kaydedildi. Sprint 07.5 ürün teslimi kabul testlerinden geçti ve inceleme için taslak PR zincirinde. Sprint 08 çalışması başlamadı.

| Sprint | Gerçekleşen çalışma | Kanıt |
|---|---|---|
| 00 · Sprint öncesi | Tek Next.js uygulamasında web tanıtımı, tarayıcı içi yük prototipi ve planlanan modül ekranları. İlk Git kapsamı `e8585b3`. | [Prototip denetimi](docs/PROJECT_STATUS.md) |
| 01 | pnpm/Turborepo web temeli, ortak tipli veri ve tasarım token'ları, modüler kabuk, yerel pazaryeri ve Playwright temeli. | [Sprint 01](docs/SPRINT_01_REPORT.md) |
| 02 | Endüstriyel tasarım, ayrı ürün sayfaları, demo kabuğu ve temsili Avrupa koridoru. | [Sprint 02](docs/SPRINT_02_REPORT.md) |
| 03 | NestJS, PostgreSQL/Prisma, oturum, organizasyon izolasyonu, özel yük kaydı, audit ve OpenAPI. Bu sprintin rapor commit'i kararlı `main` ucu. | [Sprint 03](docs/SPRINT_03_REPORT.md) |
| 04 | Kayıt, doğrulama, parola kurtarma, şirket kurulumu, ekip daveti, roller ve yerel posta kutusu. | [Sprint 04](docs/SPRINT_04_REPORT.md) |
| 04.5 | Tanıtım ve çalışma alanı görsel yenilemesi, ortak kabuk, erişim/şirket kurulum yüzeyleri, duyarlı yük tablosu ve örnek coğrafi ağ. | [Sprint 04.5](docs/SPRINT_04_5_REPORT.md) |
| 05 | Şirkete özel filo ve sürücüler, tek yükten sefer, çakışma denetimli atamalar, operasyon durumları, planlama ve özet. | [Sprint 05](docs/SPRINT_05_REPORT.md) |
| 06 | CPIE v0.1 ile sürümlü maliyet tahmini, kârlılık ve teklif eşiği, gerçekleşen gelir/gider ve mutabakat. | [Sprint 06](docs/SPRINT_06_REPORT.md) |
| 06.5 | Kaynaklı ağır vasıta kataloğu, doğrulanmış teknik alanlar, sürümlü içe aktarma ve karantina, CPIE kanıt düzeyi ve P02 kalem doğrulaması. | [Sprint 06.5](docs/SPRINT_06_5_REPORT.md) |
| 07 | Pilot açık yük yayını, teklif ve karşı teklif, iki taraflı rezervasyon, özel CPIE, mesaj/bildirim ve sefer bağlantısı. | [Sprint 07](docs/SPRINT_07_REPORT.md) |
| 07.5 | Taşıyıcı/gönderici demosu ve özel alanın ortak deneyimi, ayrı demo adaptörü, mobil ticaret, teklif karşılaştırması, P02 örnekleri ve kabul ölçümleri. | [Sprint 07.5](docs/SPRINT_07_5_REPORT.md) · [İlerleme](docs/SPRINT_07_5_PROGRESS.md) |

#### Değiştirilen dosyalar

- `AGENT_HANDOFF.md` ortak koordinasyon protokolü ve ilk devir kaydı.
- `AGENTS.md` her görev için devir belgesini okuma ve güncelleme talimatı.

#### Mimari kararlar

Mevcut mimari korundu. Çalışma sahipliği ve devir için proje kökünde ortak kayıt tutulacak. Ürün ve teknik kararlar ilgili [mimari](docs/ARCHITECTURE.md), [tasarım](DESIGN.md), [özellik durumu](docs/FEATURE_STATUS.md) ve sprint belgelerinde izlenecek.

#### Veritabanı değişiklikleri

Bu görevde model, migration veya veri değişikliği yapılmadı.

#### Bağımlılıklar

Bu görevde paket, proje becerisi veya kaynak deposu eklenmedi. Önceki tasarım ve uygulama işlerinde `frontend-design`, `interface-design`, `react-best-practices`, `ui-ux-pro-max`, `impeccable`, `design-taste-frontend`, `animate`, `fixing-motion-performance` ve `web-design-guidelines` kullanımı sprint raporlarında kayıtlı. Tasarım çalışmasında `.agents/skills/frontend-design` becerisini uygula. Önceki tasarım kararları için Sprint 01, 02 ve 04.5 raporlarını incele.

44 yerel kaynak kopyasının kayıtları arasında `anthropics/skills`, `vercel-labs/agent-skills`, `Leonxlnx/taste-skill`, `TanStack/table`, `microsoft/playwright` ve `GoogleChrome/lighthouse` bulunur. Kurulum, uygulama kullanımı ve lisans kanıtını her kaynak için doğrula. [Kaynak kurulumu](docs/SOURCE_INSTALLATION.md) · [Kaynak envanteri](docs/PROJECT_STATUS.md) · [Lisanslar](docs/THIRD_PARTY_LICENSES.md) · [Görsel varlıklar](docs/VISUAL_ASSETS.md)

#### Test sonuçları

Bu belge görevinde uygulama testleri yerelde yeniden çalıştırılmadı. Aşağıdaki sayımlar Sprint 07.5 kabul raporundan, son Sprint 07.5 ürün commit'i `2dc8b06` için sonuçlar ise GitHub Quality iş adımlarından doğrulandı.

| Kontrol | Bu görevde yerel | Sprint 07.5 kanıtı |
|---|---|---|
| Build | Çalıştırılmadı | Geçti |
| Lint | Çalıştırılmadı | Geçti. Yerel kabulde iki TanStack Table uyumluluk uyarısı kaydedildi. |
| Typecheck | Çalıştırılmadı | Strict TypeScript geçti |
| Unit test | Çalıştırılmadı | 11 test geçti |
| Integration test | Çalıştırılmadı | 29 PostgreSQL/PostGIS testi geçti |
| E2E | Çalıştırılmadı | 16 açık web/demo ve 6 özel alan Playwright testi geçti |
| Migration | Çalıştırılmadı | Boş şema ve Sprint 03 → 07 zinciri geçti |
| Güvenlik kontrolü | Belge farkı, gönderim dosyaları ve commit aralığı gönderim öncesi denetlendi | Kabul raporunda Gitleaks bulgusu ve orta veya üstü bilinen bağımlılık açığı kaydedilmedi. |

[Yerel kabul ve Lighthouse](docs/SPRINT_07_5_REPORT.md) · [Quality · push](https://github.com/skairipa08/FreightOS/actions/runs/48752415257) · [Quality · PR](https://github.com/skairipa08/FreightOS/actions/runs/48752422295)

#### GitHub durumu

- Commit'ler: Doğrulanan ürün ucu `2dc8b063cdc3f55284cdaf74d45d50953d0c8671`. Bu kaydın ayrı belge commit'i `docs: establish multi-agent handoff protocol`.
- Push durumu: Kayıt hazırlanırken yerel dal ve `origin/sprint/07.5-product-experience` ucu `2dc8b06` idi. Belge commit'inin yayın durumunu `git ls-remote origin refs/heads/sprint/07.5-product-experience` ve PR #7 commit listesiyle doğrula. GitHub görünürlüğü `PUBLIC`.
- Pull request: Mevcut taslak PR #7, Sprint 07 dalını hedefliyor. Zincir aşağıdaki sırayla açık.
- CI sonucu: Ürün ucu `2dc8b06` için push ve PR Quality başarılı. Belge commit'i için güncel durum PR #7 kontrollerinde ve sprint dalı Quality koşularında izlenir. [PR kontrolleri](https://github.com/skairipa08/FreightOS/pull/7/checks) · [Dal koşuları](https://github.com/skairipa08/FreightOS/actions/workflows/quality.yml?query=branch%3Asprint%2F07.5-product-experience)
- Gönderilmemiş değişiklikler: Başlangıçta `apps/web/next-env.d.ts` için mevcut yerel değişiklik görüldü. Kullanıcı değişikliği korundu ve belge commit'ine alınmadı. Kararlı `main` ve `origin/main` ucu `065dfd67712e26fcb4a6407306ac4c1862f4bec3`.

| Taslak PR | Kaynak dal | Hedef dal |
|---|---|---|
| [#1](https://github.com/skairipa08/FreightOS/pull/1) | `sprint/04-account-organization` | `main` |
| [#2](https://github.com/skairipa08/FreightOS/pull/2) | `sprint/04.5-visual-experience` | `sprint/04-account-organization` |
| [#3](https://github.com/skairipa08/FreightOS/pull/3) | `sprint/05-fleet-driver-trip` | `sprint/04.5-visual-experience` |
| [#4](https://github.com/skairipa08/FreightOS/pull/4) | `sprint/06-cpie-finance-engine` | `sprint/05-fleet-driver-trip` |
| [#5](https://github.com/skairipa08/FreightOS/pull/5) | `sprint/06.5-vehicle-intelligence` | `sprint/06-cpie-finance-engine` |
| [#6](https://github.com/skairipa08/FreightOS/pull/6) | `sprint/07-marketplace-bidding` | `sprint/06.5-vehicle-intelligence` |
| [#7](https://github.com/skairipa08/FreightOS/pull/7) | `sprint/07.5-product-experience` | `sprint/07-marketplace-bidding` |

#### Bilinen hatalar ve eksikler

- Katalog başlangıç seti 21 marka, 91 marka/aile birleşimi, 5 teknik varyant, 7 gözlem ve 5 eğri içeriyor. Teknik alan kapsamı seçili varyant sözleşmesinde %73,33. Doğrulanmış varyantlar Ford çekicileri ve bir Schmitz dorseyle sınırlı. EEA HDV 2024–2025 ham dosyası, sözlüğü ve lisansı doğrulanmayı bekliyor. EEA tarafında 0 satır işlendi. VECTO sürümü, lisansı ve görev çevrimi eşlemesi, daha geniş üretici/dorse kapsamı ve saha tüketim kalibrasyonu açık. VECTO çıktısını yol ölçümü sayma. [Katalog kabulü](docs/SPRINT_06_5_REPORT.md) · [Kaynaklar ve içe aktarma](docs/VEHICLE_CATALOG_SOURCES.md)
- Mesaj, bildirim ve rezervasyon listelerinde ilk 50 sonuç sınırı var. Kurgusal serbest metin örnek dilinde kalır. Yerel tarih seçicinin görünümü platform diline bağlıdır. Temiz Chromium'da kabul edilen demo akışları için hydration hatası kaydedilmedi. Bildirilen tarayıcı eklentisiyle test çalıştırılmadı. Lighthouse yerel masaüstü ölçümünde demo genel bakış LCP'si 700 ms'den 967 ms'ye çıktı. [Sprint 07.5 sınırları](docs/SPRINT_07_5_REPORT.md)
- Pazaryeri özel API'de pilot kapsamıyla sınırlı. Tam ticari doğrulama, üretim posta sağlayıcısı, kamyon rotası ve otomatik geçiş ücreti, canlı GPS, ödeme, e-CMR ve akıllı eşleştirme planlı. [Özellik durumu](docs/FEATURE_STATUS.md) · [Yol haritası](docs/ROADMAP.md)

#### Sonraki ajana devir notu

1. Antigravity oturumunda protokolü başlangıç talimatına ekle. Bu kaydın checkpoint'ini çöz, uzak dal ve PR #7 Quality sonucunu karşılaştır. Çalışma ağacı sahipliğini kontrol et ve mevcut `next-env.d.ts` değişikliğini koru. Sprint 07.5 kabul işlerini sprint değişikliği veya somut bir regresyon gerekmedikçe tekrarlama.
2. Sprint 08'e geçmeden önce pilot yayın ve erişim, taraflara özel teklif ve mesajlar, çift rezervasyon engeli, iki taraflı onay, özel sefer bağlantısı ve finans gizliliği için kabul kanıtlarını doğrula. PR incelemesini eski tabandan yeniye yürüt. Her onaylı birleştirme sonrası sonraki tabanı ve son commit'in Quality sonucunu kontrol et. [Sprint 07 kabulü](docs/SPRINT_07_REPORT.md) · [Sprint 07.5 geçişi](docs/SPRINT_07_5_REPORT.md)
3. Kullanıcı Sprint 08'i başlattığında araç, yük, boş kilometre ve kârlılık odaklı eşleştirme, araç/treyler planlama ayrımı, gelişmiş filtreler ve Gantt kapsamını kaynaklarla doğrula. Araç tipi, kapasitesi, konumu ve çok kriterli eşleştirme için ürün envanteri ile detaylı ürün ağacını birlikte oku. Vehicle Data Expansion ayrı iş paketi olarak ilerler. Katalog eksiklerini ve CPIE kanıt kapsamını eşleştirme girdilerinde göster. [Yol haritası](docs/ROADMAP.md) · [Ürün envanteri](kaynaklar/FreightOS_Urun_Envanteri_v2_0.xlsx) · [Detaylı ürün ağacı](kaynaklar/FreightOS_Detayli_Urun_Agaci_v2_0.pdf)
4. Son ürün kararı, gelecekteki **Sprint 10.5 Signature Design** aşamasında kapsamlı, özgün ve insan eliyle tasarlanmış hissi veren bir frontend dönüşümü yapılmasıdır. Bu aşama planlıdır. Sprint 08 boyunca mevcut tasarım sistemi, duyarlı ve erişilebilir arayüz, TR/EN/DE, demo/özel alan ayrımı ve API sözleşmeleri korunur.

### Görev kaydı

- Tarih ve saat: 2026-12-11T12:38:00+03:00
- Ajan: Antigravity
- Model: Gemini 4 Hydrogen (Medium)
- Sprint: 07.5 · Ürün deneyimi (denetim)
- Görev: Codex ve Antigravity ortak skill ve kaynak kütüphanesi denetimi (`docs/SKILL_INVENTORY.md`)
- Başlangıç commit'i: `fd96aa6`
- Bitiş commit'i: Çalışma ağacında uncommitted belge değişikliği (`fd96aa6` üzerinde)
- Git dalı: `sprint/07.5-product-experience`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- `D:\FreightOS\.agents\skills` (9 skill), `D:\FreightOS\.agents\sources` (44 kaynak), `%USERPROFILE%\.agents\skills` (6 skill) ve `%USERPROFILE%\.codex\skills` (1 kullanıcı + 6 `.system` skill) incelendi; `%USERPROFILE%\.gemini\config\skills` dizininin mevcut olmadığı doğrulandı.
- Her skill için kaynak repo, konum, commit/sürüm, lisans, kullanım amacı, Antigravity/Codex uyumluluğu, bağımlılıklar ve güvenlik riskleri belirlendi.
- Antigravity tarafından otomatik algılanan proje skill'leri (9 adet) ile yalnızca dosya olarak erişilebilen kaynaklar/kullanıcı skill'leri ayrıştırıldı.
- Sprint 08+ için 12 teknik alandaki eksikler ve güvenilir kaynak repo önerileri `docs/SKILL_INVENTORY.md` dosyasına kaydedildi. Mevcut skill'ler değiştirilmedi, yeni paket/skill/MCP kurulmadı, üçüncü taraf scriptleri çalıştırılmadı ve uygulama kaynak koduna dokunulmadı.

#### Değiştirilen dosyalar

- `docs/SKILL_INVENTORY.md` (yeni oluşturuldu)
- `AGENT_HANDOFF.md` (durum tablosu ve devir kaydı eklendi)

#### Test sonuçları

- Build: Çalıştırılmadı (uygulama kodu değiştirilmedi)
- Lint: Çalıştırılmadı
- Typecheck: Çalıştırılmadı
- Unit test: Çalıştırılmadı
- Integration test: Çalıştırılmadı
- E2E: Çalıştırılmadı
- Migration: Çalıştırılmadı
- Güvenlik kontrolü: Salt okuma denetimi yapıldı; incelenmemiş üçüncü taraf scriptleri çalıştırılmadı.

#### Sonraki ajana devir notu

1. Mevcut `apps/web/next-env.d.ts` yerel değişikliği korunmuştur.
2. `docs/SKILL_INVENTORY.md` içindeki önerilen Sprint 08+ skill'lerinden hangilerinin `.agents/skills/` altına kurulacağı konusunda kullanıcı onayı alınmalıdır.
3. Sprint 08 geliştirmesine kullanıcı onayı ve PR #7 doğrulaması sonrasında başlanmalıdır.

### Görev kaydı

- Tarih ve saat: 2026-12-11T12:42:30+03:00
- Ajan: Antigravity
- Model: Gemini 4 Hydrogen (Medium)
- Sprint: 07.5 · Ürün deneyimi (Sprint 08 hazırlık)
- Görev: Backend ve mühendislik skill genişletmesi (6 kaynak repo, 19 harici + 1 yerel skill)
- Başlangıç commit'i: `fd96aa6`
- Bitiş commit'i: `sprint/07.5-product-experience^{/^docs: expand backend and engineering skills for Sprint 08}`
- Git dalı: `sprint/07.5-product-experience`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- Kullanıcı onayıyla 6 kaynak repo (`obra/superpowers`, `nestjs/agent-skills`, `prisma/skills`, `supabase/agent-skills`, `addyosmani/agent-skills`, `microsoft/playwright-cli`) `.agents/sources/` altına sığ klonlandı (toplam 50 kaynak repo; `.gitignore` kapsamında Git dışı).
- Seçilen 19 harici mühendislik skill'i (MIT ve Apache-2.0) ile yeni oluşturulan `freightos-algorithm-engineering` yerel skill'i `.agents/skills/` altına eklendi (toplam 29 proje skill'i).
- Mevcut 44 kaynak repo, 9 proje skill'i ve `apps/web/next-env.d.ts` değişikliği korundu; uygulama kodu, `package.json` ve migration'lara dokunulmadı; incelenmemiş script, hook, MCP veya `@playwright/cli` kurulmadı/çalıştırılmadı.
- `docs/SKILL_INVENTORY.md`, `docs/SOURCE_INSTALLATION.md`, `docs/THIRD_PARTY_LICENSES.md` ve `AGENT_HANDOFF.md` güncellendi.

#### Değiştirilen dosyalar

- `.agents/skills/freightos-algorithm-engineering/SKILL.md` ve 19 yeni harici skill dizini
- `docs/SKILL_INVENTORY.md`
- `docs/SOURCE_INSTALLATION.md`
- `docs/THIRD_PARTY_LICENSES.md`
- `AGENT_HANDOFF.md`

#### Test sonuçları

- Build: Çalıştırılmadı (uygulama kodu değiştirilmedi)
- Lint: Çalıştırılmadı
- Typecheck: Çalıştırılmadı
- Unit test: Çalıştırılmadı
- Integration test: Çalıştırılmadı
- E2E: Çalıştırılmadı
- Migration: Çalıştırılmadı
- Güvenlik kontrolü: Tüm 6 yeni kaynağın MIT/Apache-2.0 lisansları ve commit SHA'ları doğrulandı; yalnızca `systematic-debugging/find-polluter.sh` (çalıştırılmamış benign bash yardımcısı) dışında script yok; `playwright-cli` için `@playwright/cli` paketinin kurulu olmadığı raporlandı.

#### Sonraki ajana devir notu

1. `apps/web/next-env.d.ts` üzerindeki önceden mevcut yerel değişiklik hâlâ uncommitted olarak korunmaktadır.
2. Yeni eklenen 20 skill Antigravity'nin bir sonraki oturumunda otomatik algılanacaktır; Codex proje `.agents/skills/` altından doğrudan görür.
3. `@playwright/cli` paketi kurulmamıştır; E2E testleri için mevcut `pnpm test:e2e` (`npx playwright test`) kullanılmaya devam edilir.
4. Sprint 08 geliştirmesine PR #7 kontrolleri ve kullanıcı kapsam onayıyla başlanabilir.

### Görev kaydı

- Tarih ve saat: 2026-12-11T13:30:00+03:00
- Ajan: Antigravity (Ana ajan; tek ajan akışı)
- Model: Gemini 4 Neon (Medium) — Carbon veya harici model kullanılmadı
- Sprint: 08 · Smart Matching, Return Loads & Economic Decision Engine
- Görev: Deterministik akıllı eşleştirme, dönüş yükleri, `@freightos/cpie` ekonomik karar motoru, kaynak zaman çizelgesi (Gantt), demo uyumu, 50k performans testi, kapsamlı testler ve taslak PR teslimi
- Başlangıç commit'i: `6410f64` (`sprint/07.5-product-experience` senkronize edildi)
- Bitiş commit'i: `sprint/08-smart-matching^{/^docs: record Sprint 08 CI results and closing handoff}`
- Git dalı: `sprint/08-smart-matching`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- `sprint/07.5-product-experience` yerel hazırlık commit'i (`6410f64`) denetlenip `origin`'e gönderildi ve `sprint/08-smart-matching` dalı açıldı; `AGENTS.md` güncel public depo kararına göre uyarlandı.
- `packages/contracts/src/matching.ts` ve `packages/contracts/src/vehicles.ts` üzerinden üç durumlu uygunluk (`ELIGIBLE` / `CONDITIONAL` / `INELIGIBLE`), 6 sıralama hedefi, dönüş yükü ek katkı senaryoları, araç kayıtlı konum alanları ve Özellik 22 mimari placeholder sözleşmesi (`consolidationContractSchema`) tanımlandı.
- `packages/matching` (`@freightos/matching`) saf domain paketi oluşturuldu (`policy.ts`, `eligibility.ts`, `location.ts`, `economics.ts`, `ranker.ts`, `return-loads.ts`, `types.ts`); `@freightos/cpie` çekirdeği doğrudan kullanıldı, `U` sınıfı eğriler ve düz çizgi mesafesi CPIE kesin sürüş mesafesinden dışlandı, çifte gider sayımı önlendi.
- PostgreSQL şemasına `Vehicle` konum alanları, `MatchingPolicyVersion`, `MatchingRequest`, `MatchingSnapshot`, `AuditAction.MATCHING_EVALUATED` ve `MarketplaceListing` bileşik indeksi (`202612110001_smart_matching`) eklendi; `MatchingModule` (`CandidateFinder`, `MatchingService`, `MatchingController`) ile `POST /api/v1/matching/search`, `/evaluate` ve `/return-loads` uç noktaları geliştirildi.
- `apps/web` üzerinde `SmartMatchingPanel`, `ReturnLoadsPanel`, `Planning` kaynak zaman çizelgesi (Gantt) ve `demo-workspace/matching.ts` demo adaptörü eklendi (TR/EN/DE, açık/koyu tema, mobil uyumlu).
- `docs/ROADMAP.md`, `docs/FEATURE_STATUS.md`, `docs/ARCHITECTURE.md`, `docs/SPRINT_08_PROGRESS.md` ve `docs/SPRINT_08_REPORT.md` güncellendi; 10 görsel kanıt `docs/screenshots/sprint-08/` altında üretildi.

#### Değiştirilen dosyalar

- `AGENTS.md`, `AGENT_HANDOFF.md`, `pnpm-lock.yaml`
- `packages/contracts/src/{index.ts,matching.ts,vehicles.ts}`
- `packages/matching/{package.json,tsconfig.json,src/*.ts}`
- `apps/api/{package.json,prisma/schema.prisma,prisma/migrations/202612110001_smart_matching/migration.sql,src/{app.ts,matching.ts,matching-candidates.ts,vehicles.ts},test/{matching.unit.test.ts,matching.integration.test.ts}}`
- `apps/web/{package.json,src/app/private-workspace/private-workspace.css,src/features/demo-workspace/{fixtures.ts,matching.ts,store.ts},src/features/private-workspace/{marketplace-matching.tsx,marketplace-workspace.tsx,operations-copy.ts,planning.tsx}}`
- `scripts/{test-database.cjs,test-upgrade.cjs,benchmark-matching.cjs}`, `tests/e2e/matching.spec.ts`
- `docs/{ROADMAP.md,FEATURE_STATUS.md,ARCHITECTURE.md,SPRINT_08_PROGRESS.md,SPRINT_08_REPORT.md}` ve `docs/screenshots/sprint-08/*.png`

#### Mimari kararlar

- Eşleştirme matematiği `@freightos/matching` altında saf ve yan etkisiz domain fonksiyonları olarak izole edildi; hem NestJS API hem tarayıcı demosu aynı kuralları paylaşır.
- `CandidateFinder` önce veritabanı seviyesinde `availableListing` + filtrelerle ön eleme (`take: 200`) ve toplu `Promise.all` sorguları çalıştırarak N+1 ve sınırsız Kartezyen çarpımı önler.
- Deneysel ağırlıklar (`0.30 / 0.25 / 0.25 / 0.20`, `policyVersion: 0.1.0-experimental`) sürümlüdür; eksik veri ağırlıkları asla yeniden dağıtılmaz ve `INELIGIBLE` asla kâr/aciliyet ile aşılamaz.
- `scripts/test-database.cjs` içindeki `integration` çalıştırıcısı, Node 24 test dosya zamanlamasının `integration.test.js` tohum sayımını etkilemesini önlemek için 7 entegrasyon dosyasını sırayla çalıştıracak şekilde güncellendi.

#### Veritabanı değişiklikleri

- `202612110001_smart_matching`: `Vehicle` konum sütunları, `MatchingPolicyVersion`, `MatchingRequest`, `MatchingSnapshot`, `AuditAction.MATCHING_EVALUATED`, `MarketplaceListing` bileşik indeksi. Prisma 6 ve PostgreSQL 17 mimarisi korundu.

#### Bağımlılıklar

- Yeni harici npm bağımlılığı, MCP sunucusu veya `@playwright/cli` kurulmadı; yalnızca workspace içi `@freightos/matching` paketi bağlandı.

#### Test sonuçları

- Build (`pnpm build`): 5/5 paket geçti.
- Lint (`pnpm lint`): Geçti (0 hata, mevcut 2 TanStack Table uyumluluk uyarısı).
- Typecheck (`pnpm typecheck`): 8/8 görev geçti (strict TypeScript).
- Unit test (`pnpm test`): 25/25 geçti (11 önceki + 14 Sprint 08 birim ve 100 senaryolu property-based test).
- Integration test (`pnpm test:integration`): 7/7 dosya, 30/30 test geçti (`freightos_test`).
- E2E (`pnpm test:e2e` ve `pnpm test:e2e:backend`): 17/17 açık web/demo + 6/6 arka uç Playwright testi geçti.
- Migration (`pnpm test:migration`): Sprint 03 → 08 yükseltmesi ve boş şema kurulumu geçti.
- Performans benchmark (`scripts/benchmark-matching.cjs`, 50.000 kurgusal ilan, izole geçici şema, 30 tekrar): `candidateQueryMs` P50=26,50 ms / P95=31,07 ms; `eligibilityMs` P50=12,13 ms / P95=20,83 ms; `cpieMs` P50=7,12 ms / P95=10,14 ms; `totalMs` P50=46,54 ms / P95=62,89 ms.
- Güvenlik kontrolü: `git diff` gizli bilgi/kimlik bilgisi taraması temiz (0 bulgu); `apps/web/next-env.d.ts` commit'lere alınmadı.

#### GitHub durumu

- Commit'ler: `f50530a`, `b52c74f`, `547d7f3`, `434f86e`, `d9ec340`, `b2ac909` ve bu devir kapanış commit'i.
- Push durumu: `sprint/08-smart-matching` uzak `origin` deposuna push edildi.
- Pull request: Taslak PR [#8](https://github.com/skairipa08/FreightOS/pull/8) (`sprint/08-smart-matching` → `sprint/07.5-product-experience`).
- CI sonucu: `b2ac909` için [Quality · push (`48763321696`)](https://github.com/skairipa08/FreightOS/actions/runs/48763321696/job/149908568454) ve [Quality · pull_request (`48763331379`)](https://github.com/skairipa08/FreightOS/actions/runs/48763331379/job/149908601504) başarılı geçti.
- Gönderilmemiş değişiklikler: Yok (`apps/web/next-env.d.ts` üretim derlemesi sonrası temizlendi; yerel değişiklik korunarak commit dışı tutuldu).

#### Bilinen hatalar ve eksikler

- Gerçek kamyon rotası, otomatik karayolu mesafesi, toll, canlı GPS, trafik/hava ve yasal sürüş süresi motoru Sprint 09+ kapsamındadır; düz çizgi mesafesi `STRAIGHT_LINE_APPROXIMATE` olarak kalır.
- Çoklu yük birleştirme (Özellik 22) yalnızca mimari sözleşme (`consolidationContractSchema`) düzeyindedir.
- Varsayılan eşleştirme ağırlıkları (`0.30 / 0.25 / 0.25 / 0.20`) saha kalibrasyonu öncesi deneysel mühendislik varsayımıdır.

#### Sonraki ajana devir notu

1. PR inceleme zincirini (`#1` → `#7` → `#8`) sırayla koru; kullanıcı onayı olmadan `main` dalına merge yapma.
2. Sprint 09 (gerçek kamyon rotası, otomatik mesafe, harita, GPS ve toll) başlangıcında `docs/SPRINT_08_REPORT.md` Bölüm 14 geçiş kriterlerini uygula.
3. Çalışma ağacı temiz ve `AVAILABLE` durumdadır; yeni ajan doğrudan protokolü okuyarak devralabilir.

### Görev kaydı

- Tarih ve saat: 2026-12-11T14:32:00+03:00
- Ajan: Antigravity (Ana ajan; tek ajan akışı)
- Model: Gemini 4 Neon (High) — alt ajan başlatılmadı; Carbon veya harici model kullanılmadı
- Sprint: 08.5 · Matching & Economic Engine Correctness Hardening (+ Bağlayıcı Rota ve Mesafe Kararı)
- Görev: Eşleştirme ve ekonomik karar motoru doğruluk sertleştirmesi (P0/P1/P2), kuş uçuşu/Haversine mesafelerinin operasyonel kararlardan tamamen kaldırılması, 50k benchmark ve taslak PR #9 teslimi
- Başlangıç commit'i: `42b8f48f6d4f5b68e769d355854223930da47e14` (`sprint/08-smart-matching`)
- Bitiş commit'i: `sprint/08.5-matching-hardening^{/^docs: record Sprint 08.5 CI results and closing handoff}`
- Git dalı: `sprint/08.5-matching-hardening`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- Bağlayıcı Rota ve Mesafe Kararı kalıcı olarak `AGENTS.md`, `.agents/skills/freightos-algorithm-engineering/SKILL.md`, `docs/ROADMAP.md`, `docs/FEATURE_STATUS.md` ve `AGENT_HANDOFF.md` dosyalarına işlendi; `haversineKm`, `STRAIGHT_LINE_APPROXIMATE`, `PROXIMITY` / `PROXIMITY_CORRIDOR` ve `DEMO_CITY_COORDS` kaldırıldı; Sprint 09 için sağlayıcıdan bağımsız `routeProviderContractSchema` (PTV Logistics / HERE uyumlu) tanımlandı.
- TDD Red → Green akışıyla `apps/api/test/matching.hardening.unit.test.ts` (12 regresyon testi, 10'u düzeltme öncesi kırmızı) üzerinden P0/P1 hataları yeniden üretildi ve giderildi: bilinmeyen `emptyKm` `'0'` varsayımı kaldırıldı, aynı şehir otomatik `0 km` sayılmıyor, `candidateRoadDistanceInputSchema` ile ilan bazlı karayolu mesafesi izole edildi, ortak manuel mesafe sentetik (`comparable: false`) olarak etiketlendi.
- `evaluateReturnLoadEconomics` `@freightos/cpie` üzerinde 3 ayrı yol bacağına (Leg 1 gidiş, Leg 2A boş dönüş, Leg 2B yaklaşma + dönüş yüklü + dönüş sonrası boş) bölündü; sabit `15000` kg varsayımı ve tek bacak/aynı kalem hatası giderildi; `doubleCountingChecked` dürüst doğrulamaya bağlandı.
- `economicScope` (`FULL | VARIABLE | UNAVAILABLE`) ve `CandidateFinder` içinde 13 noktalı `MarketEstimate` güncellik doğrulaması eklendi; eksik `snapshot.profiles` otomatik reddedildi.
- `eligibility.ts` içinde `ON_TRIP`/aktif sefer gelecek müsaitliği ile `MAINTENANCE` ayrıldı (`ACTIVE_TRIP_ETA_UNVERIFIED`), planlanan teslimatı aşan aktif seferler `TRIP_DELAYED_AVAILABILITY_UNVERIFIED` ile engellendi, ehliyet sınıfı uyumluluğu (`CE`/`C`/`C1`/`B`), ADR belge doğrulama ayrımı, reefer sıcaklık aralığı doğrulaması ve çekici/dorse/kombinasyon kapasite ayrımı eklendi.
- `CandidateFinder.loadSearchBatch` tek `take: 200` yerine cursor tabanlı çoklu batch taramasıyla (`maxScanBudget: 2000`) 201+ sıradaki kârlı ilanları da kapsayacak şekilde güncellendi; `scanScope` eklendi; `VIEWER` rolü için özel taşıyıcı finans verileri sunucu tarafında gizlendi (`FINANCE_ACCESS_RESTRICTED`).
- `apps/web` üzerinde `marketplace-matching.tsx`, `marketplace-workspace.tsx`, `finance-calculator.tsx`, `private-workspace.css` ve `demo-workspace/matching.ts` içinde TR/EN/DE gerekçe ve enum yerelleştirme, seçici taşma düzeltmesi, kompakt kartlar, `CONDITIONAL` doğrulama kutusu ve `CPIE detayına geç` girdi aktarımı tamamlandı.

#### Değiştirilen dosyalar

- `AGENTS.md`, `AGENT_HANDOFF.md`, `.agents/skills/freightos-algorithm-engineering/SKILL.md`
- `docs/{ROADMAP.md,FEATURE_STATUS.md,SPRINT_08_5_PROGRESS.md,SPRINT_08_5_REPORT.md}`
- `packages/contracts/src/matching.ts`, `packages/matching/src/{economics.ts,eligibility.ts,location.ts,policy.ts,ranker.ts,return-loads.ts,types.ts}`
- `apps/api/{package.json,src/{matching.ts,matching-candidates.ts},test/{matching.unit.test.ts,matching.hardening.unit.test.ts,matching.integration.test.ts}}`
- `apps/web/src/{app/private-workspace/private-workspace.css,features/demo-workspace/{fixtures.ts,matching.ts},features/private-workspace/{finance-calculator.tsx,marketplace-matching.tsx,marketplace-workspace.tsx}}`
- `scripts/benchmark-matching.cjs`, `tests/e2e/matching.spec.ts`

#### Mimari kararlar

- Gerçek karayolu verisi yoksa mesafe `UNAVAILABLE` bırakılır; kuş uçuşu/Haversine asla operasyonel skor, CPIE, boş km veya dönüş yükü katkısı için kullanılmaz.
- Mevcut Prisma 6 ve PostgreSQL 17 şeması korundu; Sprint 08.5'te şema migration'ı eklenmedi.

#### Veritabanı değişiklikleri

- Yeni veritabanı migration'ı yapılmadı (`202612110001_smart_matching` korundu).

#### Bağımlılıklar

- Yeni harici npm bağımlılığı, Playwright CLI, MCP sunucusu veya ücretli rota/toll servisi kurulmadı.

#### Test sonuçları

- Build (`pnpm build`): 5/5 paket geçti.
- Typecheck (`pnpm typecheck`): 8/8 görev geçti (strict TypeScript).
- Lint (`pnpm lint`): 0 hata (2 mevcut TanStack Table uyarısı).
- Unit test (`pnpm test`): 37/37 geçti (25 önceki + 12 yeni Sprint 08.5 sertleştirme testi; düzeltme öncesi 10/12 kırmızıydı).
- Integration test (`pnpm test:integration`): 7/7 dosya, 30/30 test geçti (`freightos_test`; 205 ilan cursor taraması, `VIEWER` redaksiyonu, 13 noktalı güncellik, mesafe izolasyonu).
- E2E (`pnpm test:e2e` ve `pnpm test:e2e:backend`): 17/17 açık web/demo + 6/6 arka uç Playwright testi geçti.
- Migration (`pnpm test:migration`): Sprint 04 → 08 yükseltmesi ve boş şema kurulumu geçti.
- Performans benchmark (`scripts/benchmark-matching.cjs`, 50.000 kurgusal ilan, 30 tekrar): `candidateQueryMs` P50=292,71 ms / P95=508,75 ms; `eligibilityMs` P50=159,10 ms / P95=204,07 ms; `cpieMs` P50=117,14 ms / P95=141,86 ms; `alternativesMs` P50=24,70 ms / P95=41,34 ms; `rankingMs` P50=1,18 ms / P95=2,43 ms; `domainTotalMs` P50=608,23 ms / P95=812,53 ms; Gerçek API E2E Tam Tarama (`ES` 1.000/1.000) P50=262,61 ms / P95=621,00 ms; Gerçek API E2E Kısmi Tarama (`TR` 2.000/16.333) P50=572,51 ms / P95=634,35 ms.
- Güvenlik kontrolü: `git diff sprint/08-smart-matching..HEAD` taraması temiz; `apps/web/next-env.d.ts` commit edilmedi.

#### GitHub durumu

- Commit'ler: `629e93c`, `ed0df8d`, `7027a6a`, `05cf947` ve bu devir kapanış commit'i.
- Push durumu: `sprint/08.5-matching-hardening` uzak `origin` deposuna gönderildi.
- Pull request: Taslak PR [#9](https://github.com/skairipa08/FreightOS/pull/9) (`sprint/08.5-matching-hardening` → `sprint/08-smart-matching`).
- CI sonucu: `05cf947` için [Quality · push (`48772730598`)](https://github.com/skairipa08/FreightOS/actions/runs/48772730598/job/149940739668) (`3m42s`) ve [Quality · pull_request (`48772739707`)](https://github.com/skairipa08/FreightOS/actions/runs/48772739707/job/149940770112) (`4m52s`) başarılı geçti.
- Gönderilmemiş değişiklikler: Yok.

#### Bilinen hatalar ve eksikler

- Gerçek kamyon rota ağı, otomatik karayolu mesafesi, alternatif harita rotaları, otomatik toll ve canlı ETA henüz uygulanmamıştır (`routeProviderContractSchema` Sprint 09 geçiş sözleşmesi olarak tanımlanmıştır).
- `adrVerifiedCertificate` ve `reeferMinTempC` / `reeferMaxTempC` alanları opsiyonel domain alanıdır; belge yükleme ve OCR Sprint 10 kapsamındadır.
- Çoklu batch tarama varsayılan bütçesi `2.000` ilandır (`partialScan` bayrağı açıkça raporlanır).

#### Sonraki ajana devir notu

1. PR inceleme zincirini (`#1` → `#8` → `#9`) sırayla koru; kullanıcı onayı olmadan `main` dalına merge yapma.
2. Sprint 09'a geçerken `AGENTS.md`, `docs/ROADMAP.md` ve `packages/contracts/src/matching.ts` içindeki `routeProviderContractSchema` üzerinden PTV Logistics / HERE uyumlu sağlayıcıdan bağımsız kamyon rotası ve otomatik geçiş ücreti entegrasyonunu başlat (ücretli abonelik/API satın alımı için kullanıcı onayı al).
3. Çalışma ağacı temiz ve `AVAILABLE` durumdadır.

### Görev kaydı

- Tarih ve saat: 2026-12-11T18:20:00+03:00
- Ajan: Antigravity (Ana ajan; tek ajan akışı)
- Model: Gemini 4 Neon (`High`) — Carbon veya harici model kullanılmadı; alt ajan başlatılmadı
- Sprint: 09 · Truck-Aware Routing, Road Network Intelligence, Toll Engine & Economic Route Optimization
- Görev: Sağlayıcıdan bağımsız kamyon rotası (`@freightos/routing`), otomatik toll/vinyet motoru, ağır vasıta kısıt denetimi, CPIE + 6 bacaklı dönüş yükü + bütçe kontrollü `MatchingModule` entegrasyonu, etkileşimli SVG harita/UI ve R01–R35 doğrulaması
- Başlangıç commit'i: `2a4954b` (`sprint/08.5-matching-hardening`)
- Bitiş commit'i: `sprint/09-truck-routing-toll-engine^{/^docs: add Sprint 09 ADR}` (Checkpoint zinciri: `175b7de`, `a658494`, `f1ee456`, `8528123`, `5d24921` ve kapanış commit'i)
- Git dalı: `sprint/09-truck-routing-toll-engine`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- **`packages/contracts` & `packages/routing` (`@freightos/routing`):** Geocoding/belirsiz konum (`AMBIGUOUS_LOCATION`), kapı/bina ofseti, şehir düzeyi yaklaşık uyarısı (`APPROXIMATE`), bağlayıcı Haversine/düz çizgi yasağı (`policy.ts`), `HERE`/`PTV_LOGISTICS`/`CUSTOM`/`FIXTURE` adaptörleri & `CapabilityRegistry`, ağır vasıta profili ve eksik profil koruması (`vehicleRestrictionsChecked: false`), otomatik toll/vinyet tekilleştirme + çift köprü geçişi koruması + TR/AB kapsam matrisi (`evaluateTolls`), tek uçuş/circuit breaker/429 retry/kota (`ProviderExecutor`, `QuotaTracker`), CPIE bacak/alternatif köprüsü ve 6 bacaklı dönüş yükü senaryo karşılaştırması tamamlandı.
- **`apps/api` & PostgreSQL 17:** 12 yeni routing/toll/cache/usage/log tablosu ve `CHECK` kısıtları içeren `202612120001_truck_routing_toll_engine` migration'ı, `RoutingModule` (`/api/v1/routing/*`), `TenantRouteCache`, `COMPANY.fixed`/`vehicleCfg` sabit overhead dağılımı düzeltmesi ve `MatchingModule` çok aşamalı `routeBudget` entegrasyonu tamamlandı; `VIEWER` direct/indirect finans redaksiyonu ve cross-tenant `404` izolasyonu uygulandı.
- **`apps/web`:** `RoutingWorkspace`, etkileşimli `RouteMap` SVG (boş kesikli vs yüklü düz bacak, 3 alternatif, Zoom/Reset, demo sentetik uyarı banner'ı), ara durak düzenleyici, `Transfer to CPIE` (`DemoFinanceBridge` R30 el sıkışması), belirsiz `Frankfurt` seçici, TR/EN/DE yerelleştirme ve heading-order Axe WCAG21AA uyumu eklendi.
- **Testler & kontrollü benchmark:** `routing.unit.test.ts` (15 test bloğu, R01–R27, R33–R35), `routing.integration.test.ts` (gerçek PG `5434` üzerinde snapshot, override audit, `VIEWER`, cross-tenant, matching bütçe), `tests/e2e/routing.spec.ts` (+7 ekran görüntüsü `docs/screenshots/sprint-09/`) ve kontrollü `100`/`1.000` benchmark (`scripts/benchmark-routing.cjs` varsayılan `1k_CONTROLLED`) doğrulandı.

#### Değiştirilen dosyalar

- `AGENTS.md`, `AGENT_HANDOFF.md`, `.agents/skills/freightos-algorithm-engineering/SKILL.md`
- `docs/{ROADMAP.md,FEATURE_STATUS.md,THIRD_PARTY_LICENSES.md,ARCHITECTURE.md,SPRINT_09_PROGRESS.md,SPRINT_09_REPORT.md,adr/ADR-009-truck-routing-toll-engine.md}`
- `docs/screenshots/sprint-09/01..07*.png`
- `packages/contracts/src/{index.ts,matching.ts,routing.ts}`
- `packages/routing/{package.json,tsconfig.json,src/**}`
- `apps/api/{package.json,prisma/schema.prisma,prisma/migrations/202612120001_truck_routing_toll_engine/migration.sql,src/**,test/routing.{unit,integration}.test.ts}`
- `apps/web/{package.json,next.config.ts,src/**}`
- `scripts/{benchmark-routing.cjs,test-database.cjs,test-upgrade.cjs}`, `tests/e2e/routing.spec.ts`, `pnpm-lock.yaml`

#### Mimari kararlar

- Ayrı `@freightos/routing` paketi ile dış ağ/adaptör sınırı deterministik CPIE/toll kurallarından izole edildi (`docs/adr/ADR-009-truck-routing-toll-engine.md`).
- Harici kimlik bilgileri olmadan hiçbir düz çizgi/Haversine fallback üretilmez (`UNAVAILABLE` / `PROVIDER_UNCONFIGURED`); PostGIS mekânsal sorguları Sprint 09.5 geofencing'e ertelendi.
- Kalıcı benchmark kararı (`DEFERRED_LOCAL_BENCHMARK`): `10k`/`50k` ve uzun stres / yüksek eşzamanlılık benchmark'ları gelecek sprintlerde açık talimat olmadıkça çalıştırılmaz; `scripts/benchmark-routing.cjs --scale=50k` ve `scripts/benchmark-matching.cjs` yerel kullanım için korunur.

#### Veritabanı değişiklikleri

- `202612120001_truck_routing_toll_engine/migration.sql` (12 yeni tablo + `AuditAction` genişletmesi; Sprint 04→09 artımlı yükseltme ve temiz kurulum test edildi).

#### Test sonuçları (Sprint 09 kapanış doğrulaması)

- `pnpm build`: Geçti (6/6 paket)
- `pnpm typecheck`: Geçti (10/10 görev)
- `pnpm lint`: Geçti (0 hata; 2 mevcut TanStack Table uyarısı)
- `pnpm test`: Geçti (**52/52** — 37 önceki + 15 Sprint 09 R01–R27, R33–R35 test bloğu)
- `pnpm test:migration` (`5434`): Geçti (Sprint 04→09 yükseltme + temiz kurulum)
- `pnpm test:integration` (`5434`): Geçti (**8/8** dosya, **31/31** test)
- `pnpm test:e2e` (`SPRINT09_SCREENSHOTS=true`): Geçti (**18/18** — 17 mevcut + `routing.spec.ts`, Axe 0 ihlal, 390px overflow `<= 1`)
- `pnpm test:e2e:backend` (`FREIGHTOS_E2E_API_PORT=3011`, temiz `5434`, ardından `3001` web rebuild): Geçti (**6/6**)
- Kontrollü `1k` benchmark (`scripts/benchmark-routing.cjs`, `FIXTURE`): Cold 100 = `48,36 ms`, Warm 100 = `26,75 ms` (cache hit `1.000`), `1.000` aday = `187,13 ms`, Cold API P50/P95 = `46,28 / 146,96 ms`, Warm API P50/P95 = `19,69 / 21,04 ms`.

#### Bilinen engeller ve devredilen işler

- **`BLOCKED_EXTERNAL_PROVIDER`:** Ortamda `HERE_API_KEY`, `PTV_API_KEY` veya `CUSTOM_ROUTING_BASE_URL` bulunmadığından ticari sağlayıcı canlı koridor duman testleri koşturulamadı; canlı anahtar sağlanıp doğrulanana kadar üretim navigasyonu hazır değildir.
- **Eksik `kaynaklar/` dosyası:** `FreightOS_CPIE_Veritabani_ve_Algoritma_Raporu_v0_2.pdf` çalışma ağacının `kaynaklar/` klasöründe bulunmamaktadır.
- **`DEFERRED_LOCAL_BENCHMARK`:** `10.000`/`50.000` ilan ve yüksek eşzamanlılık/stres benchmark'ları yerel ortama ertelendi (`$env:BENCHMARK_SCALE="50k"; node --env-file=.env scripts/benchmark-routing.cjs` ve `node --env-file=.env scripts/benchmark-matching.cjs`).
- **Sprint 09.5 devri:** Canlı/tarihsel trafik, segment ETA bazlı hava/rüzgâr/eğim (`weatherSampleAtIso`), sınır bekleme, EU 561/2006 dinlenme/takograf ve canlı GPS/geofence.

#### Sonraki ajana devir notu

1. Devam ederken **yalnızca talimat verildiğinde** Sprint 09.5'e başla; başlamadan önce `AGENT_HANDOFF.md`, `AGENTS.md` ve `docs/SPRINT_09_REPORT.md` dosyalarını oku.
2. Kalıcı `DEFERRED_LOCAL_BENCHMARK` kuralına uy: kullanıcı açıkça istemedikçe 10k/50k/stres benchmark'ları koşma; kullanım limitini özellik doğruluğu ve güvenliğe ayır.
3. Harici `HERE_API_KEY` / `PTV_API_KEY` verildiğinde ilk olarak `docs/SPRINT_09_REPORT.md` Bölüm 17'deki canlı koridor duman testlerini koşturarak `BLOCKED_EXTERNAL_PROVIDER` durumunu kapat.
4. `sprint/09-truck-routing-toll-engine` dalı yerel commit'lerle temiz ve `AVAILABLE` durumdadır; kullanıcı onayı olmadan `main`'e merge yapma ve `.env` dosyasını commit'leme.

---

### Görev kaydı · 2026-12-13 (Sprint 09.5 · Time-Aware Routing, Environmental Intelligence & Dynamic Cost Estimation · Kapanış)

- **Ajan / Model:** Antigravity / Gemini 4 Neon (`High`) — tek ajan yürütme; Carbon/harici model ve gereksiz paralel ajan kullanılmadı.
- **Dal ve commit zinciri:** `sprint/09.5-time-env-dynamic-routing` (`c3de35c` üzerinden) -> `df1f7d1` (Faz 0–2) -> `728bd2e` (Faz 3) -> `3f9ce73` (Faz 4) -> `c6cf09a` (Faz 5 tam doğrulama) -> dokümantasyon kapanış commit'i.
- **Tamamlanan kapsam:**
  - Sprint 09 hedefli denetim düzeltmeleri (1.1–1.10): RO TollRo (`>= 2026-10-01`) / NL Trucktoll (`>= 2026-07-01`) rejim tarihleri, `PROVIDER_DOCUMENTED` vs `LIVE_VERIFIED` ayrımı, operasyon bazlı faturalandırma muhasebesi, 15 dk UTC + gece yarısı tarife sınırı cache TTL'si, `PROCESS_LOCAL_SINGLEFLIGHT` etiketi + PostgreSQL `pg_advisory_xact_lock` atomik kota rezervasyonu, `VIEWER` operasyonel sıralamalı tam redaksiyon, üretimde `FIXTURE` fail-closed kilidi, değişmez child `RouteSnapshot` toll override revizyonu, net benchmark paydaları ve dönüş yükü ikili kâr etiketleri.
  - `@freightos/contracts` + `@freightos/routing`: IANA DST/gece yarısı güvenli segment zaman çizelgesi (`timeline.ts`), adaptif ~40 km/45 dk örnekleme, `TrafficProvider` (`traffic.ts`), lisans geçitli `OpenMeteoWeatherAdapter` & 384 saat ufuk/rüzgâr vektörlü `WeatherProvider` (`weather.ts`), düşük güven etiketli çevresel yakıt farkı (`environment-fuel.ts`), deterministik EU 561/2006 MP2020 & AETR motoru (`driver-hours.ts`), 8 beklemeli model (`wait-events.ts`), ETA bağımlı toll (`evaluateTimeDependentTolls`) ve varsayılan `maxIterations: 3` yakınsama döngüsü + `statusMatrix` (`engine.ts`).
  - Veritabanı & UI: `202612130001_time_aware_environmental_routing` migration, 6 toggle'lı harita katmanı, zaman/sürücü/bekleme denetimleri, 5 rozetli kapsam matrisi, Base/Optimistic/Pessimistic duyarlılık kartları ve TR/EN/DE tam yerelleştirme.
- **Doğrulanan final komutları (`c6cf09a` üzerinde):**
  - `pnpm build`: geçti (6/6 paket)
  - `pnpm typecheck`: geçti (10/10 görev)
  - `pnpm lint`: geçti (0 hata)
  - `pnpm test`: **62/62 unit testi geçti** (`routing.time-env.unit.test.ts` dâhil)
  - `pnpm test:migration`: **13 migration geçti** (Docker PG `5434`)
  - `pnpm test:integration`: **8/8 integration suite geçti**
  - `pnpm test:e2e`: **18/18 web E2E geçti** (Axe 0 ihlal, 390px taşma <=1px, 7 ekran görüntüsü `docs/screenshots/sprint-09.5/`)
  - `pnpm test:e2e:backend`: **6/6 backend E2E geçti** (`37.8s`, sonrasında `web` temiz rebuild edildi)
- **Dış engeller & ertelemeler:** Canlı HERE/PTV/Custom/Open-Meteo doğrulamaları `BLOCKED_EXTERNAL_PROVIDER` statüsünde kaldı; `10k/50k` ve uzun stres testleri kalıcı politika gereği `DEFERRED_LOCAL_BENCHMARK` olarak koşulmadı.
- **Sonraki ajan için not:** `sprint/09.5-time-env-dynamic-routing` dalı temiz ve `AVAILABLE` durumdadır. Kullanıcı açıkça istemedikçe Sprint 10'a geçme, `main`'e merge etme veya büyük ölçekli benchmark koşma.

---

### Görev kaydı · 2026-12-12 (Sprint 10 · Digital Documents, CMR/e-CMR, Electronic Proof of Delivery & Operational Trust · Kapanış)

- **Ajan / Model:** Antigravity / Gemini 4 Neon (`High`)
- **Dal ve commit zinciri:** `sprint/10-digital-documents-trust` (`9277166` üzerinden) -> `69b1dc4` (M1) -> `854fcbe` (M2) -> `d3a4cea` (M3) -> `bed5f4c` (M4) -> `4a164fc` (Gate 2 düzeltmeleri) -> `ace0de2` (Gate 1 doğrulama sabitlemesi) -> dokümantasyon kapanış commit'i (`git rev-parse HEAD`).
- **Git / PR durumu:** Yerel `sprint/10-digital-documents-trust` dalı `ace0de2` + kapanış dokümanlarıyla temiz durumdadır; kullanıcı incelemesi/onayı olmadan uzak depoya push edilmedi ve `main` dalına merge edilmedi.
- **Tamamlanan kapsam:**
  - **Sprint 09.5 kapanış denetimi (R2.1–R2.7):** R2.1 (Art. 8(4) haftalık dinlenme sıfırlaması & AETR ayrımı doğrulandı), R2.2 (`regimeSelected` / `multiManningKnown` / `fortnightlyDrivingKnown` / `weeklyRestCompensation*` eksikliğinde `COMPLIANT_VERIFIED` reddi + bir sonraki `WEEKLY_REST_45H` dinlenmesine telafi ekleme), R2.3 (çevresel yakıt farkının CPIE & sıralamaya dokunmadığı doğrulandı), R2.4 (yakınsama döngüsü sürücü planı, kısıt/yasak sınırı ve hava/ufuk değişimlerinde erken çıkışı engeller), R2.5 (açık kalkış saatinde dakika hassasiyetli cache anahtarı + en erken yerel tarife/yasak/gece yarısı/tahmin ufku TTL sıkıştırması), R2.6 (`OpenMeteoWeatherAdapter` & `TrafficProvider` `BLOCKED_EXTERNAL_PROVIDER`), R2.7 (`FreightOS_CPIE_Veritabani_ve_Algoritma_Raporu_v0_2.pdf` `kaynaklar/` dizininde yok).
  - **Domain & Backend (`@freightos/contracts`, `@freightos/documents`, `DocumentsModule`):** UNECE e-CMR (`UNTC_XI_B_11_b` 2026-12-11 + Art. 3/5/6), değişmez CMR revizyonları, `pdfkit` (`0.21.0`) + `Geist-Regular.ttf` (OFL-1.1) TR/EN/DE Unicode PDF üretimi, 2 aşamalı yükleme + sihirli bayt + SHA-256 + `LocalPrivateStorageProvider` (yetim dosya temizliği + karantina kilidi + 5 dk süreli token indirme + `S3CompatibleStorageProvider` `BLOCKED_EXTERNAL_PROVIDER`), `PdfTextExtractionAdapter` (`/ToUnicode` CMap) + `LocalOcrAdapter` (`BLOCKED_ENGINE_UNAVAILABLE`), ePOD (onaylı GPS, kısmi/hasarlı/reddedilen teslimat), belge gereksinim motoru (`matching-candidates.ts` & `trip-rules.ts`), CPIE fatura mutabakatı (`COMPLETED` sefer koruması, çoklu sefer dağıtımı, kısmi ödeme, void/ters kayıt), bekleme uyuşmazlığı zaman çizelgesi, redakte müşteri takip linki (`/api/v1/tracking/:token`), `VIEWER` redaksiyonu ve KVKK/GDPR anonimleştirme.
  - **Veritabanı & UI:** `202612140001_digital_documents_cmr_trust` migration (19 domain + 1 idempotency tablosu, 18 yeni enum, `AuditAction` genişletmeleri, kısmi benzersiz indeksler, `CHECK` kısıtları ve 10 başlangıç kuralı tohumu); özel ve demo çalışma alanlarında arşiv, uyumluluk uyarıları, OCR inceleme, CMR, 390px mobil ePOD, mutabakat/uyuşmazlık ve `/track/[token]` ekranları (TR/EN/DE).
- **Doğrulanan final komutları (`ace0de2` üzerinde, Docker PG `5434`):**
  - `pnpm build`: **7/7** Turbo build görevi geçti (`10.84s`, 8 paket)
  - `pnpm typecheck`: **12/12** Turbo typecheck görevi geçti (`8.00s`, 0 hata)
  - `pnpm lint`: **2/2** görev geçti (`4.12s`, 0 hata; 2 mevcut TanStack Table uyarısı)
  - `pnpm test`: **74/74** birim testi geçti (`2.43s`, 7 dosya)
  - `pnpm test:migration`: **14/14** Prisma migration geçti (`14.28s`)
  - `pnpm test:integration`: **41/41** PostgreSQL entegrasyon testi geçti (`31.77s`, 9 dosya)
  - `pnpm test:e2e`: **19/19** Playwright web/demo E2E testi geçti (`68.50s`, `documents.spec.ts` ve 7 ekran görüntüsü `docs/screenshots/sprint-10/` dâhil)
  - `pnpm test:e2e:backend`: **7/7** Playwright gerçek API + PostgreSQL E2E testi geçti (`53.96s`)
  - Performans benchmark'ları (`benchmark-routing.cjs`, `benchmark-matching.cjs`): Kalıcı `DEFERRED_LOCAL_BENCHMARK` politikası gereği çalıştırılmadı.
- **Dış engeller & ertelemeler:** `S3`, canlı malware tarayıcı, `tesseract` / harici OCR, nitelikli e-imza TSP, eFTI, canlı otorite doğrulaması ve HERE/PTV/Open-Meteo `BLOCKED_EXTERNAL_PROVIDER` statüsündedir.
- **Sonraki ajan için not:** `sprint/10-digital-documents-trust` dalı temiz ve `AVAILABLE` durumdadır. **Kullanıcı açıkça talimat vermedikçe Sprint 10.5'e başlama**, `main` dalına merge etme veya büyük ölçekli benchmark koşma.

---

### Görev kaydı · 2026-12-12 (Sprint 10.5 · Signature Design System, Product Identity & UX Consolidation · Kapanış)

- **Ajan / Model:** Antigravity / Gemini 4 Neon (`High`)
- **Dal ve commit zinciri:** `sprint/10.5-signature-design` (`3309cd5` üzerinden; test edilmiş Sprint 10 kodu `ace0de2`) -> `aab44ce` (Sprint 10 7 maddelik hedefli denetim düzeltmeleri) -> `4fe43c2` (Signature Design System, paylaşılan UI, P0/P1 ekran ergonomisi ve 7 ekran görüntüsü) -> `3e30dbe` (`POST /trips/check` sözleşme uyumu, açık tema WCAG kontrast ve 768px DE başlık taşması düzeltmesi) -> dokümantasyon kapanış commit'i (`git rev-parse HEAD`).
- **Git / PR durumu:** Yerel `sprint/10.5-signature-design` dalı `3e30dbe` + kapanış dokümanlarıyla temiz durumdadır; kullanıcı incelemesi/onayı olmadan uzak depoya push edilmedi ve `main` dalına merge edilmedi. `.env` dosyası commit'lere alınmadı ve yeni harici npm bağımlılığı eklenmedi.
- **Tamamlanan kapsam:**
  - **Sprint 10 kapanış hedefli denetimi (7/7 madde kapatıldı):**
    1. Üretim fail-closed tarama kilidi: `DOCUMENTS_ALLOW_UNSCANNED_RELEASE` üretimde reddedilir; üretimde `releaseQuarantine`, `createShare`, `issueDownloadToken` ve `downloadByToken` yalnızca `scanStatus === 'CLEAN'` için izin verir (`403 UNSCANNED_RELEASE_BLOCKED_IN_PRODUCTION` / `UNSCANNED_SHARE_BLOCKED_IN_PRODUCTION` / `QUARANTINE_BLOCKED`).
    2. PDF ayrıştırıcı kaynak sınırları: `packages/documents/src/pdf-text-parser.ts` üzerinde `DEFAULT_PDF_PARSER_LIMITS` (`10 MB` giriş, `2 MB`/stream, `8 MB` kümülatif şişirme, `256` stream, `4096` nesne, `100` sayfa, `32768` CMap girişi, `512 KB` metin, `1500 ms` zaman aşımı), `PdfParserLimitError` ve `zlib.inflateSync(..., { maxOutputLength })` uygulandı; `extraction-provider.ts` hata kodunu `FAILED` olarak döndürür.
    3. Karantina/enfekte sürüm OCR koruması: `startExtraction` dosya baytlarını okumadan önce `quarantined` / `INFECTED` (ve üretimde `scanStatus !== 'CLEAN'`) için `403 QUARANTINE_BLOCKED` + audit kaydı üretir.
    4. Zorunlu belge kuralı & karantina uyumluluğu: `requirements-engine.ts` / `document-requirements.ts` / `trip-rules.ts` / `trips.ts` güncel sürüm karantinalı/enfekte ise `VERIFIED` / `COMPLIANT_VERIFIED` üretimini engeller; `verifyAssignment` üretimde veya `DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK=true` iken `409 MANDATORY_DOCUMENT_MISSING` döner (`POST /trips/check` geriye dönük sözleşmesi korunarak).
    5. UNECE e-CMR Art. 3/5 ve eFTI ayrımı: `art3AuthenticationClass`, `art5ProcedureStatus` ve `eftiClassification` (`mandatoryForEcmrContractValidity: false`) ile AB B2G eFTI ve sözleşmesel UNECE e-CMR geçerliliği ayrıştırıldı.
    6. KVKK/GDPR anonimleştirme tamlığı: `anonymizeDocument` tüm güncel ve tarihsel ikili dosyaları temizler, aktif paylaşım/indirme tokenlarını anında iptal eder, `documentId`/`versionId` OCR verilerini, ePOD fotoğraf açıklamalarını, bekleme uyuşmazlığı notlarını, CMR kişi/sürücü alanlarını ve imza `signerAuthority` alanını maskeler; değişmez `SHA-256` `contentHash` ve `AuditLog` korunur.
    7. Güvenlik & erişim doğrulaması: `listDocuments` içindeki `VIEWER` filtre ezilme hatası `AND` ile birleştirilerek giderildi; token, iptal ve idempotency akışları birim/entegrasyon testleriyle doğrulandı.
  - **FreightOS Signature Design System & UX Konsolidasyonu:**
    - `packages/design-tokens/tokens.css`: Kanonik `--fos-*` koyu ve açık tema token seti (yüzeyler, sınırlar, WCAG AA metin/vurgu token'ları, risk/finans/durum sinyalleri, harita ve grafik katmanları, tipografi/yoğunluk ölçeği). Açık tema `--fos-accent: #0b5a40` ve `--fos-bg-active: #dff4ec` ile yüksek kontrast sağlandı.
    - `apps/web/src/app/globals.css` tekilleştirildi; `workspace-sprint-02.css` ve `private-workspace.css` kanonik `--fos-*` token'larına taşındı (56px üst çubuk, 236px sol menü, 4/6/8px mimari yarıçaplar, 1180px altında kompakt tablet başlığı).
    - Paylaşılan bileşenler (`app-shell.tsx`, `feedback.tsx` `StatusBadge` + `SourceTag`, `workspace-presentation.tsx` şirket/mod rozeti + `⌘K` arama rozeti) ve P0/P1 ekranları (`overview.tsx`, `trips.tsx`, `route-map.tsx`, `finance-estimate-view.tsx`, `epod-panel.tsx`, `cmr-workspace.tsx`, `tracking-client.tsx`) standartlaştırıldı.
    - `tests/e2e/signature-design.spec.ts` ve 7 temsili görsel kanıt (`docs/screenshots/sprint-10.5/01..07*.png`) üretildi ve görsel inceleme sonrası 3 CSS kusuru düzeltilip yeniden doğrulandı.
- **Doğrulanan final komutları (`3e30dbe` üzerinde, Docker PG `5434`):**
  - `pnpm build`: **7/7** Turbo build görevi geçti (8 paket, 42/42 Next.js sayfası, Prisma v6.19.3)
  - `pnpm typecheck`: **12/12** Turbo typecheck görevi geçti (0 hata)
  - `pnpm lint`: **2/2** görev geçti (0 hata; 2 mevcut TanStack Table uyarısı)
  - `pnpm test`: **75/75** birim testi geçti (0 hata)
  - `pnpm test:migration`: **14/14** Prisma migration geçti
  - `pnpm test:integration`: **42/42** PostgreSQL entegrasyon testi geçti (9/9 dosya)
  - `pnpm test:e2e`: **20/20** Playwright web/demo E2E testi geçti (`signature-design.spec.ts`, koyu/açık tema Axe WCAG 2.1 AA 0 ihlal, 390px mobil ve DE taşma `<= 1px` dâhil)
  - `pnpm test:e2e:backend`: **7/7** Playwright gerçek API + PostgreSQL E2E testi geçti (768px DE tablet ve koyu/açık tema Axe 0 ihlal dâhil)
  - Performans benchmark'ları: Kalıcı `DEFERRED_LOCAL_BENCHMARK` politikası gereği çalıştırılmadı.
- **Dış engeller & ertelemeler:** `S3`, canlı malware tarayıcı, `tesseract` / harici OCR, nitelikli e-imza TSP, eFTI, canlı otorite doğrulaması ve HERE/PTV/Open-Meteo `BLOCKED_EXTERNAL_PROVIDER` statüsünde kalır.
- **Sonraki ajan için not:** `sprint/10.5-signature-design` dalı temiz ve `AVAILABLE` durumdadır. **Kullanıcı açıkça talimat vermedikçe Sprint 11'e başlama**, incelemesiz `main` dalına merge etme veya büyük ölçekli benchmark koşma.

---

### Görev kaydı · 2026-12-12 (Sprint 11 · Pilot Readiness, Real Data Validation & Targeted UX Optimization · Kapanış)

- **Ajan / Model:** Antigravity / Gemini 4 Neon (`High`)
- **Dal ve commit zinciri:** `sprint/11-pilot-readiness` (`ab7a2eb` üzerinden; Sprint 10.5 son kod commit'i `3e30dbe`) -> `dfa7829` (pilot karar akışı, CPIE gerçekleşen/kalibrasyon, fail-closed güvenlik, 12 senaryolu rota doğrulama, hedefli UX düzeltmeleri, testler ve ekran görüntüleri) + kapanış dokümantasyon commit'i (`git rev-parse HEAD`). `.env` git dışı korundu, incelemesiz `main` merge yapılmadı ve yeni harici bağımlılık eklenmedi.
- **Tamamlanan kapsam:**
  - **Hedefli Signature Design düzeltmeleri:** Routing Workspace (masaüstü sticky primary harita `1.65fr : 0.9fr`, harita altı boşluk giderimi, `Kartlar / Tablo` alternatif görünüm seçici, `<details class="route-detail-accordion">` açılır detaylar + 390px mobil taşma `<= 1px` düzeltmesi, açık `Synthetic / Fixture data` etiketi), Dashboard (`Overview` altında sahte KPI/grafik olmadan gerçek operasyon/finans kayıtlarından `Action required` şeridi ve `VIEWER` redaksiyonu), Marketplace & Matching (satır yoğunluğu iyileştirmesi, 5'li öncelik şeridi, `Rule fit index` vs hukuki/ekonomik onay ayrımı, eksik veride yanıltıcı pozitif rozet engeli) ve Mobil ePOD (tek birleştirilmiş durum butonları, duruma göre koşullu hasar/eksik/çekince alanları, tam okunabilir `<textarea>` onay metni, sadeleştirilmiş fotoğraf ve çizim imza açıklaması).
  - **Pilot Karar Akışı (`@freightos/contracts`, `@freightos/matching`, `PilotModule`, `/app/pilot`):** Gemlik–Orhangazi ↔ Gebze–Dilovası (ilk) ve Düzce–Arifiye/Sakarya (yedek) koridorları, ADR dışı standart tenteli çekici-dorse FTL kapsamı, aktif pazaryeri ilanı olmadan 4 senaryolu karşılaştırma (`RETURN_EMPTY`, `ACCEPT_RETURN_OFFER`, `ALTERNATIVE_OFFER`, `nextConfirmedJob`), ek katkı vs toplam sefer kârı ayrımı, eksik maliyette `INCOMPLETE_DATA_WITHHELD`, belirsiz gelecek gelirin hariç tutulması, kararı değiştiren maliyet farkları ve `VIEWER` gizliliği.
  - **Gerçek Rota & Toll Doğrulama (12 senaryo):** `scripts/validate-routing-providers.cjs` ve `apps/api/test/routing.validation.unit.test.ts` (C01–C12 + kaynaklı `USER_PROVIDED` manuel pilot girişi); canlı anahtar olmadığı için `HERE`/`PTV`/`CUSTOM` `BLOCKED_EXTERNAL_PROVIDER` statüsünde korundu.
  - **Gerçekleşen Sefer Verisi & CPIE Kalibrasyonu:** 7 boyutlu gerçek/tahmin karşılaştırması, yakıt satın alımı (`L`) vs ölçülmüş tüketim (`L_MEASURED`) ayrımı, seçilmeyen dönüş teklifinin kazanç sayılmaması, hata kategorizasyonu, değişmez `FinancialEstimate` snapshot koruması ve insan onaylı sürümlü `CpieCalibrationProposal` (`202612150001_pilot_readiness_calibration` migration).
  - **Pilot Veri Güvenliği & Telemetri:** Ekonomik karar aşaması (`economicPhaseReady: true`) vs üretimde fail-closed operasyonel belge yükleme kilidi (`MALWARE_SCANNER_MODE=UNCONFIGURED` iken `403 OPERATIONAL_DOCUMENTS_BLOCKED_IN_PRODUCTION` + `ClamAvLocalScanner` `CLAMAV_LOCAL` adaptörü), `PilotDecisionRecord` + `AuditLog` üzerinden karar süresi/kapsam/sapma/yanlış olumlu/tekrar kullanım telemetrisi ve dürüst `NOT_ACHIEVED_NO_REAL_DATA` hedefleri.
  - **Yol Haritası Genişletmesi:** `docs/ROADMAP.md` ve `docs/FEATURE_STATUS.md` içine `Sprint 11.5 — Multi-Vehicle Intelligence & Consumption Database` (`PLANNED`, başlatılmadı) eklendi.
- **Doğrulanan final komutları (temiz Docker PG 17.5 `127.0.0.1:5434/freightos_test`):**
  - `pnpm build`: **7/7** Turbo build görevi geçti (`apps/web` 43/43 rota `/app/pilot` dâhil)
  - `pnpm typecheck`: **12/12** Turbo typecheck görevi geçti (**0** hata)
  - `pnpm lint`: **2/2** görev geçti (**0** hata; 2 mevcut TanStack Table uyarısı)
  - `pnpm test`: **78/78** birim testi geçti
  - `pnpm test:migration`: **15/15** Prisma migration geçti
  - `pnpm test:integration`: **10/10** dosya, **43/43** PostgreSQL entegrasyon testi geçti (`integration.test.ts` içinde 2.1 MB `/docs-json` için Node 24/supertest keep-alive yerine `fetch` kullanıldı; tüm iddialar korundu)
  - `pnpm test:e2e`: **21/21** Playwright Web/Demo E2E testi geçti (`tests/e2e/pilot-readiness.spec.ts` ve `docs/screenshots/sprint-11/01..05*.png` dâhil)
  - `pnpm test:e2e:backend`: **7/7** Playwright gerçek API + PostgreSQL E2E testi geçti
  - Performans benchmark'ları (`benchmark-routing.cjs`, `benchmark-matching.cjs`): Kalıcı `DEFERRED_LOCAL_BENCHMARK` politikası gereği çalıştırılmadı.
- **Sonraki ajan için not:** `sprint/11-pilot-readiness` dalı temiz ve `AVAILABLE` durumdadır. Gerçek müşteri, rota veya tüketim verisi kullanılmadığı için pilot hedefleri açık beklemektedir. **Kullanıcı açıkça talimat vermedikçe ve tüketim veritabanı teknik referansı sağlanmadıkça Sprint 11.5 implementasyonuna başlama**, `main` dalına incelemesiz merge yapma veya büyük ölçekli benchmark koşma.


### Görev kaydı · Sprint 11.1 frontend checkpoint

- Tarih ve saat: 2026-12-12T14:33:00+03:00
- Ajan / model: Codex / GPT-6
- Başlangıç: `18e207d`. Son uygulama commit'i: `b051e04`.
- Dal: `sprint/11.1-frontend-overhaul`. Durum: `AVAILABLE` (kısmi teslim).
- Çalışma ve dosyalar: [Sprint 11.1 raporu](docs/SPRINT_11_1_REPORT.md). Çalışma alanı web sunumu, erişilebilirlik, i18n ve E2E testleri.
- Mimari ve veritabanı: API ve şema değişikliği yok. pnpm kilit dosyası mevcut `@freightos/documents` bağlantısıyla eşitlendi.
- Doğrulama: Build, lint (iki mevcut uyarı), 12 typecheck görevi, 78 birim testi, tam demo koşusunda 21 E2E ve son pilot değişikliklerinde hedefli Playwright/Axe geçti. Temiz PostGIS'te 15 migration ve 7 özel alan E2E testi geçti. Ayrı API entegrasyon ve migration yükseltme paketleri çalıştırılmadı.
- GitHub: Yetkili public hedef GitHub'da `PRIVATE` görünüyor ve Sprint 11 taban dalı uzak depoda yok. Push ve PR bekliyor, uzak CI sonucu yok.
- Devir: Geniş frontend yenilemesinin açık maddeleri raporda. Kullanıcının `D:/FreightOS` çalışma ağacındaki değişiklikleri korundu.


### Görev kaydı · Sprint 11.1 devam checkpoint’i

- Tarih ve saat: 2026-12-12T16:08:16+03:00
- Ajan: Codex
- Sprint ve dal: `sprint/11.1-frontend-overhaul`
- Başlangıç commit'i: `2e0b118`
- Uygulama checkpoint'i: `7f4ed4f`
- Durum: `AVAILABLE` (kısmi)
- P0 uygulaması, görsel doğrulama, kalan maddeler ve GitHub durumu [Sprint raporunda](docs/SPRINT_11_1_REPORT.md) kayıtlı.
- API entegrasyon ve backend E2E için ayrı yerel PostGIS örneği gerekiyor. Docker Desktop bu oturumda başlayamadı. Mevcut migration geçmişi korundu.
- Uzak depo public. Doğrudan Sprint 11 PR tabanı yok. Sprint 11.5'e başlanmadı.

### Görev kaydı · Sprint 11.1 Pazaryeri görsel onayı

- 2026-12-12T17:38:02+03:00 · Codex / GPT-6 · sprint/11.1-frontend-overhaul · 7253284 → c646ee3 · AWAITING_VISUAL_APPROVAL
- [Rapor ve üç ekran görüntüsü](docs/SPRINT_11_1_VISUAL_RESET.md). apps/web/preview bağımsız yerel prototip. ESLint üretilen Next dosyalarını hariç tutar. Uygulama rotası, API, mimari, şema ve bağımlılıklar değişmedi.
- Önizleme typecheck, lint, hedefli Playwright ve Axe geçti. Gönderim dosyaları ve Git farkı incelendi. Build, unit, entegrasyon, backend E2E, migration ve benchmark çalıştırılmadı. Önceki Docker engeli açık.
- Yerel commit. Push, PR ve uzak CI yok. Sprint 11.1 açık. Görsel onay gelmeden diğer ekranlara veya Sprint 11.5'e geçme.

### Görev kaydı · Sprint 11.1 görsel aktarımı

- 2026-12-12T19:02:27+03:00 · Codex / GPT-6 · sprint/11.1-frontend-overhaul · ce8e22e → 32928df · AVAILABLE
- Kullanıcı prototipi ve aktarımı onayladı. Demo ve özel alan kabuğu, ilan listesi ve ayrıntıları, genel bakış, rota girişleri, finans, karar, belge ve operasyon yüzeyleri güncellendi. [Uygulama, testler ve ekranlar](docs/SPRINT_11_1_REPORT.md).
- Değişiklikler apps/web/src, packages/design-tokens, tests, DESIGN.md ve docs altında. API, mimari, veritabanı şeması ve bağımlılıklar değişmedi.
- Build, typecheck, lint (2 mevcut uyarı), 78 unit, 43 entegrasyon, migration, 22 demo ve 7 backend E2E geçti. Son görsel ayarlar için derleme ve hedefli Axe kontrolleri geçti. PostgreSQL 17 geçici sunucusu kapatıldı. PostGIS doğrulaması açık.
- Git farkı ve gizli bilgi denetimi yapıldı. Yerel checkpoint korundu. Push, PR, uzak CI ve dağıtım yok. Sprint 11.5 başlatılmadı.

### 2026-12-13T00:39:02+03:00 · Sprint 11.5 · PAUSED

- Kullanıcı hedefi duraklattı. Önceki SHA 9b05d601495af77ea6f9bff2e5d5ffc4acfdae2b. Yeni kayıt başlığı `checkpoint(11.5): preserve reviewed scenario ranking and paused handoff`. GPT-6 oturumu kullanıldı. ASTRA 6.3 Medium seçilemedi.
- Katalog, Türkçe PDF, geçişler, çoklu yük, rezervasyon, operasyon ve finans akışları ile seçilebilir sıralama kaydedildi. [Ara rapor](docs/SPRINT_11_5_REPORT.md) kabul durumunu, komutları ve eksikleri içerir. Build, tip, lint, 85 birim ve hedefli 7 test geçti. Önceki tam entegrasyon 44 geçti. Son özel tarayıcı testinde hesap açma 500 döndü, değişiklik olmadan tekrar geçti. Test PostgreSQL sunucusu kapatıldı.
- Yeniden başlarken `git status -sb`, `git log -2`, `git diff --check ff6a696..HEAD` ile doğrula. Raporun son SHA ve denetim kaydını tamamla. Eksik yasal ve sağlayıcı kapsamını, dinamik değişiklikleri ve uçtan uca kabulü kontrol et. Uzak 11.1 tabanı yok. Push, PR, CI, dağıtım ve Sprint 12 yok.
### Görev kaydı · 2026-12-13T05:40:40+03:00

- Codex · GPT-6. İstenen ASTRA 6.3 Medium seçilemedi. Kullanıcı talebi üzerine üç saat beklendi. 05.12 TRT itibarıyla 77bf6e4 üzerinden aynı dalda devam edildi.
- Sprint 11.5 · `sprint/11.5-multi-vehicle-consolidation` · Yerel kısmi kabul, AVAILABLE.
- Taban ff6a6964945a76559ebda1f39dff2ae3f810442b. Test edilen sürüm d657d331eb0322892869436c0a7518f6acb64a78. Kapanış `docs(sprint-11.5): record tested revision, acceptance gaps and handoff`.

#### Yapılan çalışmalar ve dosyalar
- [Kabul raporu](docs/SPRINT_11_5_REPORT.md), [ADR](docs/adr/ADR-011-5-multi-consignment.md), [kalıcı veri ve PDF](kaynaklar/FreightOS_MultiVehicle_Database_v1_0/README.md). 101 dosya, 25 uygulama ve devir kontrol noktası, ardından belge kaydı.
- Kapsamlı katalog, paket, parsiyel ilan, ek yük, tek araçta zaman ve kapasite, sürümlü tahsis, ePOD, ret, yeni deneme ve defter. Son aşamada Hilux, City Cargo, dört ülke kontrolü, taban yerleşimi ve kalan kesim senaryosu eklendi.
- Mimari korundu. PlanBooking, SharedPlan ve PlanEvent, takip kapsamı için iki migration. Yeni uygulama bağımlılığı yok.

#### Test sonuçları
- Build 7/7, lint 0 hata ve iki mevcut uyarı, typecheck 12/12, birim 87/87, entegrasyon 44/44, özel E2E 8/8, demo E2E 25/25. Temiz şema ve yükseltme geçti. Yerel PostgreSQL 17.12 kapatıldı. PostGIS ve canlı sağlayıcı çalıştırılmadı.
- 206 kayıttan 190 kabul, 16 karantina. İkinci aktarım 21 kaynağın tamamını tanıdı. 11.5 Git geçmişinde yaygın gizli anahtar kalıpları ve hassas dosya adı eşleşmesi yok.

#### GitHub durumu ve sonraki çalışma
- Yalnız yerel commit. Uzak ana dal 065dfd67712e26fcb4a6407306ac4c1862f4bec3. Herkese açık depoda uzak 11.1 tabanı bulunmadı. Önceki 35 commit için yayımlama kararı yok. Push, PR, CI, merge ve dağıtım yapılmadı.
- Önce `git status -sb`, `git log -2`, `git diff --check ff6a696..HEAD` ve `python kaynaklar/FreightOS_MultiVehicle_Database_v1_0/validate.py`. Raporun açık kabul listesindeki sürücü geçmişi, mevzuat, dinamik rota, kalibrasyon ve pilot şartlarını kontrol et. Sağlayıcı kimlik bilgileri olmadan canlı sonuç üretme. Sprint 12 için ayrı talimat bekle.

### 2026-12-13T12:47:14+03:00 · Sprint 11.5 yerel teslim
- ecc08c82da3ff3d8ffb2cd71f149fbb8e6b94126 uygulama sürümü. Kalan rota olayı ve ton-km tahsisi kaydedildi. Son belge commit başlığı `docs: record Sprint 11.5 allocation and remaining route verification`.
- pnpm build, typecheck, lint (iki uyarı), test (88), odaklı API (10), test:e2e consolidation.spec.ts (3) ve test:e2e:backend consolidation.spec.ts (1) geçti. Tam paketler tekrar edilmedi. Yerel deneme PostgreSQL kapalı.
- Canlı rota, yasal kapsam, kalibrasyon, PostGIS CI ve saha pilotu açık. Önceki yayımlanmamış geçmiş korunarak yerel teslim yapıldı. Push, PR ve dağıtım yok.

### 2026-12-13T12:48:55+03:00 · Sprint 11.5 karşılaştırma
- aa02b7ffb5872c9fa5886a75a04645f851c34641 son teslim kapsamı, günlük kâr ve ton-km hedefleri. pnpm --filter @freightos/contracts build, pnpm --filter api exec tsc, pnpm --filter web typecheck ve node --test apps/api/dist/test/consolidation.unit.test.js (10/10) geçti. Tarayıcı paketi tekrarlanmadı. Açık kabul maddeleri sprint raporunda. Push ve Sprint 12 yok.

### 2026-12-13T12:51:01+03:00 · Sprint 11.5
- fb88cc334d646b3a5c18444a5b321c270eaf566e Ek yük önerileri sürücü, araç ve römorkun ortak boş zaman aralığıyla sınırlıdır. Açık seferler, geçerli rezervasyonlar ve mevcut yük atamaları kontrol edilir. API derlemesi ve PostgreSQL üzerinde consolidation.integration.test.js geçti. Aynı taslak için tarama rezervasyondan önce 200, çakışan rezervasyon sırasında 409, serbest bırakılınca 200 döndü. Yerel test veritabanı durduruldu. Sprint 12 başlamadı.

### 2026-12-13T12:52:39+03:00 · Sprint 11.5
- b164d52658a56fa2a89523880639ad4d60242ffb Özel ekrandaki Ek yük ara işlemi sürümlü POST ile taramayı kaydeder. GET önizlemesi planı değiştirmez. POST /manifests/:id/candidates tarama zamanı, algoritma, sınırlar, sabit sıra, aday kimlikleri, sürümler ve sonuçları PlanEvent içinde tutar. Listeye yalnız son olay taramaysa sayı ve zaman özeti döner. Ayrıntılar yeniden yetkili tarama gerektirir. Sözleşme ve API derlemeleri, web tip kontrolü ve PostgreSQL konsolidasyon testi geçti. Farklı şirket 404, eski sürüm 409 döndürdü. Bu değişiklik için tarayıcı tekrarı yapılmadı. Sprint 12 başlamadı.

### 2026-12-13T12:56:15+03:00 · Sprint 11.5
- d8dcacaef20d216eba4554bbb70287a89dc4d364 Gönderi geçmişi ve alıcı takibi, tarama ve rota kayıtlarını fiziksel hareketlerden ayırır. İlk özel tarayıcı koşusu onaydan sonra zaman aşımına uğradı. Ortak olay okuyucusu düzeltildikten sonra API ve web derlemesi, PostgreSQL entegrasyonu ve pnpm test:e2e:backend consolidation.spec.ts geçti. Yenilemede tarama özeti ve günlük kâr tercihi, CMR, takip bağlantısı, mobil teslim, kapanış ve Axe kontrol edildi. Sevk öncesi takip PLANNED döndürdü. Sprint 12 başlamadı.

### 2026-12-13T12:58:01+03:00 · Sprint 11.5
- cbe833afb220967a6600df5a1674062458ec5472 Durak denemelerinde beklenen, işlenen, kalan, hasarlı ve eksik adetler ayrı gösterilir. Son değişiklik için sözleşme, eşleştirme ve API derlemesi ile web tip kontrolü geçti. Yeni testler çalıştırılmadı. Kullanıcı talebiyle ek geliştirme ve testler durduruldu. Görev mevcut haliyle kapatıldı, sprint kabulü kısmi kaldı. Sprint 12 başlamadı.

### 2026-12-13T13:12:40+03:00 · Windows ortamı ve GitHub senkronizasyonu

- Codex / GPT-6 · sprint/11.5-multi-vehicle-consolidation · 3f7ef9a → 00ea11e → 0377577 → `docs: hand off native Windows development and publication checks` · AVAILABLE.
- [Windows talimatı](README.md) ve AGENTS.md güncellendi. START_FREIGHTOS.cmd Git üzerinden bu ağacı bulur ve http://localhost:3000 adresini açar. STOP_FREIGHTOS.cmd yalnızca kaydedilen süreçleri kapatır. Paylaşılan PostgreSQL açık kalır. Sürüm sekme başlığında, günlükler .data/windows-dev altında. Next dev, API ve beş paket izlenir. Mevcut uygulama tasarımı ve mimarisi korundu. Yeni bağımlılık yok. Geist lisansı eklendi.
- Yerel PostgreSQL 17.12 cold-20261213-130320-992 yedeğinden sonra freightos üzerinde 11 bekleyen migration uygulandı, 17/17 güncel. Test veritabanı kullanılmadı. 21 katalog kaynağı tekrarda atlandı, 35 teknik varyant, 16 karantina. Aynı dosyaları içeren yerel ZIP ve otomatik next-env.d.ts farkı commit dışı.
- Yerel örnek şirketlerde kuzey taşıyıcı, güney gönderici ve pilot erişimi açık. Mevcut parolalar korundu. Yerel API ile kurgusal araç, sürücü, iki taşıma işi ve bir parsiyel ilan oluşturuldu. Demo /app/jobs, özel alan /private-workspace → Taşıma işleri. Geçerli iş ve yetki olmadan planlayıcı görünmez.
- API ve paket derlemeleri, tarayıcıda HMR, iki yükle demo kapasite ve ilk yükleme, özel oturum, 19 menü ve katalog kontrol edildi. İlk geniş Node izleyicisi proxy hatalarına yol açtı. Derlenmiş JS dizinleriyle sınırlandı. Yerel tam regresyon, lint, ayrı typecheck, unit, entegrasyon, benchmark ve PostGIS çalıştırılmadı. Sprint kabul eksikleri ve canlı sağlayıcı sınırları değişmedi.
- 74 önceki commit incelendi. Gitleaks eşleşmeleri katalog kimlikleri ve test tarife kodları. 09–11.1 dalları gönderildi. Quality 09, 09.5 ve 11.1 başarılı. 10, 10.5 ve 11 eski kilit dosyasında durdu, 11.1 bağlantıyı içeriyor. Bu kayıt 11.5 gönderimi öncesidir. Son uzak SHA, 11.1 tabanlı taslak PR ve CI için git ls-remote origin ve gh pr view kullan. Main birleştirmesi veya dağıtım yok.

### 2026-12-13T13:27:26+03:00 · Sprint 11.5.1
- 15a1b0f tabanı, 4034a5c hesap ve geçmiş, 0019f7d arayüz, son commit başlığı `docs and copy: close the eight Sprint 11.5.1 items`. Yalnız kullanıcı listesinin ilk sekiz maddesi. Yeni bağımlılık veya şema değişikliği yok.
- API ve web derlendi, web tip kontrolü geçti. Ayrı yerel PostgreSQL 55115 üzerinde 12 birim ve 1 entegrasyon, ardından özel Playwright consolidation.spec.ts 1/1 geçti. Son belge uyarılarının metin değişikliği sonrasında belge paketleri ve uzun testler çalıştırılmadı. Test kümesi kapatıldı. 3000/3001 hizmetleri korundu.
- GitHub hedefi sprint/11.5-multi-vehicle-consolidation. Ana dala birleştirme ve dağıtım yok. Otomatik next-env.d.ts farkı ve yerel ZIP kapsam dışı. Ayrıntılar docs/FEATURE_STATUS.md içinde.

### 2026-12-13T16:02:36+03:00 · Sprint 11.5.2
- 4c43af3 → e8216b6 → `feat(web): preview grouped loads and confirm remaining stop changes`. Önceki PR #11 Quality kontrolünde kapalı dönüş gideri ayrıntılarına bakan iki eski test başarısız. Kapsam dışı bırakıldı.
- Yalnız ek yük grupları ve kalan durak optimizasyonu. Sınırlar docs/FEATURE_STATUS.md içinde. Mevcut ilan, rezervasyon, saat, kapasite, sürüm ve teslim kanıtı denetimleri korunur. Ücretli yol servisi çağrılmadı. Yeni bağımlılık veya migration yok.
- Sözleşme, eşleştirme, API ve web derlendi. Yerel 55115 üzerinde 14 birim ve 1 PostgreSQL testi, ayrıca pnpm test:e2e:backend consolidation.spec.ts (8,8 s) geçti. İki teslimin yer değiştirmesi, yenileme ve ePOD kapanışı sınandı. Uzun paketler çalıştırılmadı. Yerel ZIP ve otomatik next-env.d.ts değişikliği korunuyor. PR tabanı codex/sprint-11.5.1. Ana dal ve dağıtım kapsam dışı.

### 2026-12-13T18:17:20+03:00 · Codex / GPT-6 · Sprint 11.5.3

- AVAILABLE · codex/sprint-11.5.3 · 51ea103 → fb99e25 → 1d76f35 → `docs: record Sprint 11.5.3 release evidence`.
- Fixed two closed comparison assertions and Windows launcher branch lookup. Updated AGENTS.md and status, roadmap, decision, change and sprint records. No architecture, dependency, data or schema change.
- Lint passed with two warnings, build and typecheck passed, 93 unit, 44 integration, 25 public and 8 backend browser tests passed on final local runs. Clean and staged migrations passed. No confirmed secret in scanned history. See [gate evidence](docs/SPRINT_11_5_3_REPORT.md) for initial failures and limits.
- [Quality](https://github.com/skairipa08/FreightOS/actions/runs/49125724831) passed on fb99e25. Check [PR #13](https://github.com/skairipa08/FreightOS/pull/13) against codex/sprint-11.5.2 for the published closure SHA and final CI. No merge. Generated Next types and the local research ZIP excluded. Local D:/FreightOS launchers point to the current worktree.
- Use STOP_FREIGHTOS.cmd before rebuilding on Windows and START_FREIGHTOS.cmd afterward. Review the consolidation plan and intermittent test outcomes. Live providers remain blocked.

### 2026-12-13T18:38:09+03:00 · Codex · FreightOS 11.5 follow-up 3
- AVAILABLE · codex/refused-delivery-redirect · f87048e → 870968b → docs: record refused delivery verification.
- Only refused deliveries can be redirected. Operator attestation, scoped booking visibility, tracking revocation, road review and fresh proof. No schema or dependency change. Windows launchers in both working directories recognize this branch.
- Contracts and API compiled, web typecheck passed. 14 unit checks passed. The reused test database failed an earlier group lookup. A new schema needed the catalog seed. The focused two-shipper integration passed on isolated PostgreSQL with that seed. Test server stopped. No browser suite, paid provider, deployment or merge. Local Next type changes and the research ZIP remain excluded.

### 2026-12-13T18:49:29+03:00 · Codex · FreightOS 11.5 follow-up 4
- AVAILABLE · codex/driver-access · 9b50f34 → e263c29 → docs: record scoped driver access and checks. Parent PR #14 passed CI.
- Assigned driver workspace and proof flows only. Both local Windows launchers recognize this branch. No dependency changes. Apply 202612160003_driver_role before API startup. The existing Windows start script runs migrations.
- Contracts, API, web types, changed web ESLint and 14 unit checks passed. A test variable naming collision was fixed before the final build. Isolated seeded PostgreSQL scenario passed with two drivers, scoped photo upload, signature, fresh proof, redirect, repeated actions and role removal. Clean migration chain passed separately. Temporary 390 px Playwright check used mocked HTTP responses. No full suite, outbound invitation, shared database migration, merge or deployment. Test server stopped. Local Next types and ZIP remain excluded.

## Sprint 11.5.4 · Windows preview

Preview protected at f87048e. See [results](docs/SPRINT_11_5_4_REPORT.md) and PR #16 for final CI. No main changes.

### 2026-12-14T23:01:31.2101841+03:00 · Codex / GPT-6 · P0 · REVIEW_REQUIRED

codex/design-lock, 97af908 → 1f01c46. Onay kaynağı 32928df ve ff6a696. ZIP yerel indirme yolunda yok. İlk kontrolde 3000 boştu. Önceki sunucu kaydı f87048e. Eski yerel yönlendirme driver-access dalını seçiyor, dal filtresi reddediyordu. Hidrasyon günlüğünde bis_skin_checked eklentisi görüldü. Yeni Windows başlatıcısı ayrı profil ve tam SHA kullanır. D:/FreightOS yerel başlat/durdur yönlendirmesi bu dala sabitlendi. Repo dışı yedekler p0 dizininde. Next'in ürettiği next-env değişikliğini gönderme.

Ortak token ve kabuk, manifest stilleri, AGENTS, DESIGN, özellik durumu ve Playwright görsel kontrolleri güncellendi. Yeni bağımlılık, iş mantığı veya şema değişikliği yok. Yerel 17 geçiş güncel. İlk katalog denemesi başarısız, ayrı kontrol ve tekrar başlatma geçti. Derleme 7/7, lint iki mevcut uyarı, typecheck, 3+93 test, E2E 31/31 ve genişletilmiş görsel paket 12/12 geçti. Altı referansta eşik üstü piksel oranı %0–1,11. Yerel özel entegrasyon ve geçiş testleri çalıştırılmadı. Git farkı ve veri denetimi temiz. Gönderim ve CI kaydı için codex/design-lock PR kontrollerini incele. Otomatik birleştirme yok.

### 2026-12-14T23:04:52.7135888+03:00 · Codex / GPT-6 · P0 · REVIEW_REQUIRED

9001685, PR #17. Tanıtımda 3ebd4be kaynaklı eski yeşil önizlemeler bulundu. Genel bakış ve pazaryeri PNG dosyaları ff6a696 referansıyla birebir eşlendi. Statik içe aktarma değişen dosyaya yeni URL verir. Görsellerin içerik eşitliği test kapsamına alındı. 3000 portunda 37 yol × 2 tercih × 3 boyutta 222 görüntü alındı. Oturumsuz özel alan ve onboarding isteklerinde beklenen 401 dışında konsol hatası veya sayfa taşması yok. Tanıtım ve hesap ekranlarının kendi teması korunur. Yeni bağımlılık ve veritabanı değişikliği yok. Son commit ve CI için PR #17 kontrollerini doğrula.

### 2026-12-14T23:08:38.3158327+03:00 · Codex / GPT-6 · P0 · REVIEW_REQUIRED

82e3058 yerel build, typecheck, lint ve 38 E2E geçti. Linux Quality 49379721634 tek piksel karşılaştırmasında %2,74–4,60 farklılık gösterdi. Onay dosyaları değişmeden tüm platformlara 4×4 ortalama karşılaştırma ve kesin palet kontrolleri eklendi. Windows tek piksel kontrolü de korunuyor. Güncellenen altı kontrol yerelde geçti. PR #17 son SHA kontrollerini esas al. Ürün kodu değişmedi.

### 2026-12-14T23:16:13.8075643+03:00 · Codex / GPT-6 · P0 · REVIEW_REQUIRED

33aaeb0 yerelde 38/38. Quality 49381177429 yalnız CPIE karşılaştırmasında başarısız. 0019f7d ile sonradan eklenen sabit ve değişken maliyet satırları ayrıca kontrol ediliyor. Gerçek görüntü korunuyor. Yalnız 11.1 karşılaştırma çekiminde iki yeni satır çıkarılınca piksel ve blok farkı yerelde sıfır. Referanslar ve ürün kodu değişmedi. PR #17 son kontrollerini doğrula.

### 2026-12-16T17:19:09.6741226+03:00 · Codex GPT-6 · PR-01 · BLOCKED

pr01/FreightOS · codex/pilot-release-baseline · 26cd60f → 9e651b7 → e9d687c. [Manifest, tests and rollback](docs/pilot-readiness/PR-01.md). Setup, seed, health, restore and restart passed. No migration or dependency added. Review against codex/tr-legal-pages. Check the draft PR for the published SHA and Quality results. Resolve divergent #14/#15 first. Keep generated Next types and private pilot state local.

### 2026-12-16T18:07:53.9400152+03:00 · Codex GPT-6 · PR-01 follow-up · REVIEW_REQUIRED

Driver branch c99ea85, PR #15. Reproduced the missing driverId at Sprint 04. Scoped both historical membership reads and tested the owner after the driver migration. Isolated staged upgrade and clean install passed. Migration SQL untouched. Full checks on GitHub and in the pilot worktree. Local Next types and research files excluded.

### 2026-12-16T18:16:00.7053732+03:00 · Codex GPT-6 · PR-01 integration · REVIEW_REQUIRED

pr01/FreightOS · codex/pilot-release-baseline · fc830cb → 0685225 → 2aaea5e → 5fc32cc. Integrated #14 and repaired #15 (4e27bc7) into the pilot only. Both migration files retained, no dependency changes. [Evidence and rollback](docs/pilot-readiness/PR-01.md). Build, typecheck, lint, 105 unit, 45 integration, 40+9 browser, 19 migrations, restore and extra driver browser checks passed after the documented reruns. Check [#25](https://github.com/skairipa08/FreightOS/pull/25) for published docs SHA and final CI. No production actions or main merge.

### 2026-12-19T17:36:42.325332+03:00 · Codex GPT-6 · PR-02 · REVIEW_REQUIRED

pr02/FreightOS · codex/pilot-trust · 0ac3777 → aa514a3. [Taslak #26](https://github.com/skairipa08/FreightOS/pull/26) PR-01 dalını hedefliyor. [Testler, Semgrep bulguları, yerel ekran görüntüleri, geçiş ve geri dönüş](docs/pilot-readiness/PR-02.md). Hukuki onay, saklama ve sağlayıcı hakları bekliyor. Ana dala birleştirme yapılmadı.

### 2026-12-20T03:25:14.985880+03:00 · Codex GPT-6 · PR-04 · REVIEW_REQUIRED

pr04/FreightOS · codex/pilot-cpie-actuals · 9033eea → 5c35d9e. [Taslak #28](https://github.com/skairipa08/FreightOS/pull/28) PR-02 tabanını hedefler. [Test, ekran, Semgrep ve geri dönüş kaydı](docs/pilot-readiness/PR-04.md). Ayrı web 3400, API 3402 ve PostgreSQL 55441/55442 kullanıldı. PR-03 d0c2bb2 ile çakışma görülmedi. Ana dala birleştirme yapılmadı.


### 2026-12-20T08:15:22+03:00 · Codex GPT-6 · PR-07 · REVIEW_REQUIRED

D:/FreightOS-pr07 · codex/pilot-pr-07 · 7047e6b ürün tabanı, e911205 test eki. PR-01–06 ataları doğrulandı. Davetli başlangıç, finans ve sürücü kapsamı, Excel korumaları ve kabul testleri güncellendi. Build, tip denetimi, lint, birim, temiz şema entegrasyonu, geçiş ve DB geri yükleme geçti. Yerel başlatıcı bu çalışma ağacında. Sağlayıcı, hukuk ve gerçek veri izinleri açık. Kapsam, komutlar ve NO-GO gerekçeleri [PR-07](docs/pilot-readiness/PR-07.md) içinde. Ana dala birleştirme veya üretim kurulumu yapılmadı. Taslak PR ve CI için bu dalın GitHub durumunu doğrula.

### 2026-12-20T08:21:05+03:00 · Codex GPT-6 · PR-07 ek kabul

[Taslak PR #31](https://github.com/skairipa08/FreightOS/pull/31) `freightos_pilot_pr_six` tabanında açık. 41 açık ve 10 backend Playwright testi geçti. Pilot geri bildirimi Güven Merkezi kuyruğuna eklendi, izinli saha kaydı dışındaki hedefler başarı olarak gösterilmez. Ek migration `202612200003_pilot_feedback`; yalıtılmış test şeması yükseltildi ve triyaj testi geçti. Başlatıcı bu çalışma ağacında, güvenli çalışma koşulları PR-07 kaydında. Yayın durumu NO-GO. Son commit CI sonucu PR kontrollerindedir.

### 2026-12-20T15:24:00+03:00 · Antigravity · RC-04 Faz 1 (Konsolidasyon) · IN_PROGRESS

`autonomous_release_preparation` çalışma ağacında `origin/codex/rc-03` (`c1fb7bc`) üzerinden izole `codex/rc-04` dalı açıldı. PR-01–07 ve RC-01–03 ataları ile `e911205` (`apps/api/test/pr06.integration.test.ts`, PR-07 ek doğrulamaları korunarak) doğrulandı. `infrastructure_procurement_research/kaynaklar/RC-02.1/` belgeleri (PDF, Excel, `KAYNAKLAR.md`, kontrol listesi) depoya alındı. `.gitignore` içinde `.env.production.example` izlemesi düzeltildi ve gizli bilgi içermeyen `infrastructure/deploy/.env.production.example` eklendi. Faz 2'de `compose.production.yaml` `internal: true` ağında API/ClamAV dış erişim kısıtı ele alınacak. Yayın durumu **NO-GO**.

### 2026-12-20T15:35:00+03:00 · Antigravity · RC-04 Faz 2–8 · REVIEW_REQUIRED

`codex/rc-04` dalında commit'ler `43bd371` → `a76cfd8` → `2237bb3` → `68ae7a7` → `3deea48` → `0461f33` → `9963753` tamamlandı. `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (`3/3` + `123/123`), `test_tomtom.py` (`3/3`), `semgrep` (`0` bulgu) ve eşzamanlılık/yük testleri geçti. Canlı TCMB/ECB `18.12.2026` kurlarıyla güncel formül tabanlı Excel finansal model (`kaynaklar/RC-04/`), Valhalla değerlendirmesi, mevcut admin panelinde gizli bilgisiz operasyon görünürlüğü ve Türkçe satış/pilot rehberi oluşturuldu. Docker Linux motoru (`BLOCKED_LOCAL_DOCKER_DAEMON`), izole DB entegrasyon/E2E testleri (Çalıştırılmadı), dış sağlayıcı anahtarları (`BLOCKED_EXTERNAL_PROVIDER`) ve hukuki onaylar açık olduğundan yayın kararı **NO-GO**. Ayrıntılar: [RC-04 denetim paketi](docs/pilot-readiness/RC-04.md). `main` dalına birleştirme yapılmadı.


### 2026-12-20T20:11:30+03:00 · Antigravity · LD-FIX-02 (AUD-01–28 Final Remediation) · REVIEW_REQUIRED

`ld_fix_02_final_remediation` dalında (`ac72411` / PR #39 üzerinden) kalan bağımsız denetim bulguları kapatıldı:
- **Toll (`AUD-01-R`, `AUD-02-R`, `AUD-04-R`):** Her `INCLUDED` oturumu tek pencere üretir ve en fazla tek köprü geçişini tüketir. Orantılı indeks tahmini ve keyfi edge-count eşiği kaldırılarak gerçek Valhalla `edge.begin_shape_index`/`end_shape_index` topolojisine geçildi; belirsiz eşleşmeler `TOLL_AMBIGUOUS:*` olarak işaretlenir ve `TollEngine` → `CPIE` → sıralama zincirinde `PARTIAL` olarak yayılır.
- **Yakıt ve dinamik CPIE (`AUD-05-R`, `AUD-11-R`, `AUD-19-R`, `AUD-24..28`):** Geofabrik OSM PBF'ten 81/81 resmî il sınırı poligonu (`admin_level=4`, ODbL-1.0, 200 KB) çıkarıldı (`packages/routing/src/data/turkey-provinces-81.ts`). Yakıt ikmal duraklarında mesafe, kalan yakıt, boş depo kapasitesi, sapma yakıt/toll/süre doğrulandı; sabit `31/22` tüketim ve `'0.00'` sürücü/sabit maliyet kaldırıldı; tarihli FX doğrulaması (`convertCurrencyStrict`), çok noktalı rota ETA hava örneklemesi (`sampleWeatherAlongRouteAtEtas`) ve İstanbul kesimine sınırlı İBB proxy (`computeIstanbulRouteShare`) eklendi; `RouteAlternative.dynamicContext` ve `matching.ts` canlı veri bağlantısı tamamlandı.
- **Yayın blokajları:** `apps/api/test/pr05.integration.test.ts` içinde açık test SMS `SANDBOX` config enjeksiyonu yapıldı (üretim fail-closed korundu, 2/2 PASS). `scripts/test-upgrade.cjs` izole geçici PostgreSQL/PostGIS veritabanında checksum değiştirmeden **32/32** temiz kurulum + PR-06→LD-01..06 yükseltmesini doğruladı (PASS).
- **Test kanıtları:** Valhalla Docker yeniden derlendi (canlı Gebze–Bursa: `2950.00` + `410.00` + `TOLL_COVERAGE_PARTIAL`); Python `9/9`, hedefli LD unit `30/30`, API unit `131/131`, `pnpm build` (`web` 55/55), `typecheck` `12/12`, `lint` `2/2`, Semgrep `0`, migration `PASS`, integration `17/18` (`consolidation` yeniden kullanılan DB'deki eski ilan kalıntısıyla `line 215` verdi), browser E2E `41/41`, backend E2E `10/10`.
- **Yayın durumu:** **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`). Ticari lisans/API kapıları kapalıdır. Ayrıntılar: [docs/LD-FIX-01.md](docs/LD-FIX-01.md).

### 2026-12-20T20:32:00+03:00 · Antigravity · LD-FIX-03 (AUD-19-R/29–34) · REVIEW_REQUIRED

`ld_fix_03_economic_closure` (taban: `d7d8105`, PR #40). Dinamik trafik/hava artık `TruckRoutingEngine.calculateRoutes` içinde kanonik CPIE ve `simulateDriverHours` öncesinde çalışır (`apps/api/src/routing.ts` post-hoc mutasyon kaldırıldı). Motor (`InMemoryRouteCache`) ve API önbellek anahtarlarına `liveDynamicKey` + `structuredClone` + `<= 300s` TTL eklendi. Kısmi il yakıt kapsamı (`AUD-32`) `'PARTIAL'` + `PARTIAL_PROVINCE_FUEL_COVERAGE` döndürür; `matching.ts` gecikmeyi `effectiveWaitHours` ile iletir (`AUD-33`); `consolidation.integration.test.ts` test organizasyonu temizliğiyle (`CLOSED`) **18/18** entegrasyon paketi geçti (`AUD-34`). Doğrulama: `build`/`typecheck`/`lint` PASS (`web` 55/55), Semgrep 0 bulgu, API unit `131/131`, LD unit `33/33`, `test-upgrade` `32/32`, PostGIS integration `18/18` (`53/53`), browser E2E `41/41`, backend E2E `10/10`. Yayın durumu **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`). Ana dala birleştirme yapılmadı.

### 2026-12-20T20:40:00+03:00 · Antigravity · LD-FIX-03 Ek Kapatma (AUD-35/36) · REVIEW_REQUIRED

`ld_fix_03_economic_closure` (`c27771f` üstü, PR #42). **AUD-35:** `matching.ts` uydurma `120 dk` bekleme yedeği kaldırıldı (`resolveRouteWaitHours`); gömülü trafik gecikmesi için `engine.ts` içinde gerçek çift sayım hatası düzeltildi (`trafficDelayIncludedInEta: true` segmentlerinde `+68 dk` İBB proxy eklenmesi engellendi). **AUD-36:** `returnLoads` DB transaction dışında `useTruckRouting`/`routeBudget` ile `this.routing.calculate` hattına bağlandı. Doğrulama: `build`/`typecheck`/`lint` PASS, Semgrep 0 bulgu, API unit `131/131`, LD unit `35/35`, PostGIS integration `18/18` (`53/53`). PR #42 CI (`quality`) push sonrası tekrar kontrol edilmelidir. Yayın durumu **NO-GO**.

### 2026-12-20T20:52:30+03:00 · Antigravity · MAIN CONSOLIDATION · AVAILABLE

- **Yedekler:** `backup/main-pre-consolidation-20261220` dalı ve `pre-main-consolidation-20261220` etiketli (annotated) tag'i `origin/main` (`065dfd6`) üzerinden oluşturuldu ve `origin` deposuna push edildi.
- **Ata doğrulaması:** Tüm PR-01–07, RC-01–04, LD-01–06 ve LD-FIX-01/02/03 dalları `origin/ld_fix_03_economic_closure` (`dbd0d00`, PR #42) atasındadır. `origin/main` üzerinde `dbd0d00` dışında bağımsız commit yoktur (`0/217`). Kapsam dışı/birleştirilmemiş 3 dal korundu ve otomatik birleştirilmedi: `origin/codex/kratos-lead-engine` (`bfed75a`), `origin/global_localization_turkish_policy` (`e64ff41`), `origin/integration/master-stabilization-v1` (`bf3a553`).
- **Kapanan denetim açığı (`returnCompare`):** `apps/api/src/routing.ts` içinde `loadLiveDynamicContext` ayrıştırıldı ve doğrudan `returnCompare()` uç noktası kanonik `liveDynamicContext` bağlamını `TruckRoutingEngine.compareReturnLoads` metoduna geçirecek şekilde bağlandı. `packages/routing/src/engine.ts` içinde `compareReturnLoads` artık gömülü olmayan İstanbul geçişlerinde İBB canlı gecikmesini `calendarDurationMinutes`/`arrivalAt`/`durationBreakdown` üzerine uygularken `trafficDelayIncludedInEta: true` segmentlerinde çift sayımı engeller (`DYNAMIC_TRAFFIC_DOUBLE_COUNT_PREVENTED`). Regresyon testi `apps/api/test/ld-fix-03.unit.test.ts` dosyasına eklendi.
- **Doğrulama kanıtları (tek temiz geçiş):** `pnpm build` (8 paket PASS, `web` 55/55), `pnpm typecheck` PASS, `pnpm lint` PASS, `pnpm test` (`131/131` PASS), Python gateway (`test_gateway_audit.py` `9/9`, `infrastructure/marmara` `3/3` PASS), `pnpm test:migration` (`32/32` temiz kurulum + yükseltme PASS, Docker PG17.5+PostGIS 3.5.2), `pnpm test:integration` (`18/18` paket PASS), `pnpm test:e2e:backend` (`10/10` PASS), `pnpm test:e2e` (`41/41` PASS). PR #42 GitHub Actions `quality` kontrolleri her iki iş için PASS (`8m44s`, `8m14s`).
- **Kapı durumu:** `LIVE_DATA_PRODUCTION_GATE=false`, ticari yayın kararı **NO-GO**. Ücretli satın alma, kamuya açık dağıtım veya veri silme yapılmadı.

## 2026-12-21T15:20:48+03:00 SEC-00 · Codex · independent review pending

Base 484ba73 on codex/sec-00. See docs/sec00/TOOLCHAIN.md for installation evidence, runtime blockers and scope. No product scans or release gate changes. Stop pending independent review.

## 2026-12-21T18:56:57+03:00 SEC-00-FIX · Codex

Resumed 32a0a427. Runtime blockers cleared. Fixture and upstream checks passed. See docs/sec00/TOOLCHAIN.md. Independent review pending. No baseline started.

## 2026-12-21T19:07:00+03:00 SEC-0.5 · Codex · REVIEW_REQUIRED

D:/fos-sec00 and codex/sec-0.5. Accepted SEC-00 parent 510085535c9be9c8c3cf0afb5fd661f3c171c645. Audit target 484ba73e5bbc0b28848c4d40538d1649c49a0d54 with successful target Quality run 50660367866. The main worktree and separate development branches were preserved. See [SEC-0.5 results](docs/security/BASELINE.md) for verification and gaps. Four high and three medium findings await independent review. Raw evidence remains in the ignored audit directory. No product code, database, dependencies, production gates, provider integrations, merge, PR or deployment changed. Application build, migration, integration and E2E were not run locally. SEC-01 remains pending independent review.

## 2026-12-21T19:32:08+03:00 SEC-01 · Codex · REVIEW_REQUIRED

Branch codex/sec-01 in D:/fos-sec00, accepted SEC-0.5 parent 59ca349ad9be426292a837297e5b85bf20c4a9e8 and product base 484ba73e5bbc0b28848c4d40538d1649c49a0d54. See [SEC-01](docs/security/SEC01.md) for completed tests and release blockers. Verify published checks and effective branch rules at handoff. Preserve NO-GO, concurrent branches and unsigned history. Independent review required. SEC-02 has not started.

## 2026-12-21T20:06:13+03:00 SEC-01-FIX · Codex · REVIEW_REQUIRED

D:/fos-sec00 and codex/sec-01. Continued PR #56 at 9bebe14133267ab2eeb0bd1ce1390c04d895cb55. See [review corrections](docs/security/SEC01_FIX.md) and [SEC-09 blockers](docs/security/SEC09_RELEASE_BLOCKERS.md). Active main ruleset 30139330 and owner emergency bypass preserved. Signing remains pending. Evidence is on the PR, with independent review required before SEC-02.

## 2026-12-21 · Codex · SEC-02 · REVIEW_REQUIRED

D:/fos-sec00 on codex/sec-02 stacked on codex/sec-01 at 854b2cdf647e8c1fa7a04ee878173b7c34bf31d5. See [SEC-02 progress and report](docs/security/SEC02.md). Preserve the private toolchain, active ruleset, SEC01-EX01, concurrent work and NO-GO. Verify exact head and both checks on the draft PR. Independent review required before advancing.

## 2026-12-22 · Codex · SEC-02-FIX · REVIEW_REQUIRED

D:/fos-sec00 on codex/sec-02, PR #57 stacked on #56. Resumed c457d4aa53efe0e8d9e5a9f27b8dfa243b31366f. Main advanced through #55 independently. Read [SEC-02-FIX](docs/security/SEC02_FIX.md) and check the exact published PR head and both checks before acceptance. Preserve the isolated toolchain, existing exceptions, review rules and SEC-09 NO-GO gates. No SEC-03 authorization.

## 2026-12-26 · Codex · SEC-02-FIX-2 · REVIEW_REQUIRED

D:/fos-sec00 on codex/sec-02. Resumed PR #57 at 8b7ea26af35537034e3998591bac4f19e2cc5aa4. [Evidence](docs/security/SEC02_FIX_2.md) covers the three independent review findings. Verify hosted checks and independent review at the latest PR revision. Preserve #56, concurrent main changes and SEC-09 blockers. No SEC-03.

## 2026-12-26 · [SEC-02-FIX-3](docs/security/SEC02_FIX_3.md)

D:/fos-sec00 on codex/sec-02, PR #57. Verify both CI checks and independent review before starting SEC-03. Preserve SEC-09 NO-GO.

## 2026-12-26 · SEC-03 · IN PROGRESS

Codex in D:/fos-sec00 switched to codex/sec-03 from independently accepted SEC-02-FIX-3 at 3a0d56a34fef28cc061b7add78ce80a9826279e7. PR #57 remains stacked on #56. Main 2826ee7376e62f5d3b221d2c31a98d29cd56da07 remains separate. [Quality](https://github.com/skairipa08/FreightOS/actions/runs/51884591510) and [Security](https://github.com/skairipa08/FreightOS/actions/runs/51884591521) passed for #57. Agent acceptance does not replace required GitHub approval.

SEC-03 initial checkpoint expands the existing API unit test to cover all six organization roles and 23 permissions. Product inventory items 46, 67 and 104 and the corresponding product tree entries cover fleet location, document sharing and per-user authorization. pnpm --filter api exec tsc, pnpm --filter api exec eslint test/unit.test.ts and node --test apps/api/dist/test/unit.test.js passed (12 tests). These checks exercise the role table only. The SEC-0.5 endpoint inventory predates this branch. Route-level authorization, independent tenants, shared marketplace flows, revocation, object/field filtering, files, exports, background work and pooled RLS evaluation still need SEC-03 evidence. No runtime policy change or production access.

## 2026-12-26 · [SEC-03](docs/security/SEC03.md)

D:/fos-sec00, codex/sec-03 stacked on #57 at 3a0d56a34fef28cc061b7add78ce80a9826279e7. Review required. Reuse the private toolchain and retain SEC-09 NO-GO. No SEC-04 work.

## 2026-12-26 · [SEC-04](docs/security/SEC04.md)

Codex in D:/fos-sec00 on codex/sec-04 stacked on #74 at 9066db79f4d0c00b17ed7512066cf425370e909c. See the report for tests and residual risks. Verify hosted CI and independent review on the PR. Preserve SEC-09 NO-GO. No SEC-05 work.

## 2026-12-26 · [SEC-05](docs/security/SEC05.md)

D:/fos-sec00 on codex/sec-05, stacked on #75 at 729e19f80e760bf269b00e722bc9fa7841af863a. Reuse .sec00. See the draft PR for final SHA, CI and independent review. Preserve concurrent main, financial snapshots and SEC-09 NO-GO. Stop here.

## 2026-12-26 · [SEC-06](docs/security/SEC06.md)

D:/fos-sec00 on codex/sec-06 stacked on #78 at f1b51a8029438a64a8b542044ad722f7f2d3d300. Preserve .sec00, concurrent main and SEC-09 NO-GO. Check PR for verified SHA, CI and independent review. Stop at SEC-06.

## 2026-12-27 · [SEC-07](docs/security/SEC07.md)

D:/fos-sec00 on codex/sec-07 stacked on #79 at 09f334de3b72c541a3e04247d10229097d90ecc3. Code 0edab94416c0f0a05ee8cca8ccb1c586920c63f5 passed six isolated integrations. Use the stacked PR for final CI and independent review. Preserve .sec00 and separate main work. Maintain NO-GO and stop at SEC-07.

## 2026-12-27 · [SEC-08](docs/security/SEC08.md)

D:/fos-sec00 on codex/sec-08 stacked on #80 at 890d6b13cc6cd232c3a00376f4e56482f68697f2. Code checkpoint 5196727bf2779a191ebbf2e7f5f58059d9b42010. Local targeted 69 unit and 14 integration tests passed. Refer to the stacked PR for final CI and independent review. Preserve .sec00, other worktrees and NO-GO. Stop at SEC-08.

## 2026-12-27 · [SEC-09](docs/security/SEC09.md)

D:/fos-sec00 on codex/sec-09 stacked on #81 at 326f7840e786bcf435d811634a56dfebc0e28525. Code 8c6f3ad72c20959e7bc4f6db4cde362e72212440. Isolated recovery passed with 37 migrations. See stacked PR for final SHA, CI and independent agent review. Preserve .sec00 and NO-GO. No deployment or merge.

## 2026-12-27T13:55:36+03:00 · [SEC-10](docs/security/SEC10.md)

D:/fos-sec00 codex/sec-10 from 2403582f339d62b80ce1694ba40a04fcbc74e0eb. Redacted alerts and restricted audit grants passed synthetic delivery and recovery tests. External on-call delivery remains blocked. Preserve NO-GO, .sec00 and other worktrees. See stacked PR for final evidence.

## 2026-12-27T14:11:31+03:00 · [SEC-11](docs/security/FINAL_SECURITY_AUDIT.md)

D:/fos-sec00 codex/sec-11 from 44d73206772a368a15360ac7fa9e757371b4415b. Independent candidate review returned security NO-GO. Synthetic contracts passed. Expanded Semgrep failed and 55 image matches remain open. Preserve NO-GO, .sec00 and other worktrees. See stacked PR for final evidence.

### 2026-12-21T19:07:00+03:00 · Antigravity · SPRINT 01–11 FINAL · REVIEW_REQUIRED

- **Dal / Yedek:** `integration/sprint-01-11-consolidation-20261221` (taban `484ba73`, geri alma etiketi `pre-sprint-01-11-consolidation-20261221`).
- **PR Zinciri:** #44 (`MAIN-AUDIT`), #45 (`01-FIX`), #46 (`LOCAL-SYNC`), #47 (`LD-07A`), #48 (`LD-07B`), #49 (`LD-07C`), #50 (`LD-07D`), #51 (`UI-TR`), #52 (`REC-01`), #53 (`DRV-01`), #54 (`OPS-01`) + Final Entegrasyon PR'ı (birleştirme yapılmadı).
- **Korunan birleştirilmemiş dallar:** `origin/codex/kratos-lead-engine` (`431a13d` — önceki `bfed75a` kaydı güncellendi), `origin/global_localization_turkish_policy` (`e64ff41`), `origin/integration/master-stabilization-v1` (`bf3a553`).
- **Doğrulama:** `pnpm build` (8/8, `web` 55/55), `pnpm typecheck`, `pnpm lint`, `pnpm test` (`185/185`), `format-tr.unit.test.mjs` (`1/1`), Python Valhalla (`9/9`) **PASS**. Docker Linux motoru kapalı olduğundan yerel Docker Valhalla/DB/E2E çalıştırılmadı.
- **Kapı durumu:** `LIVE_DATA_PRODUCTION_GATE=false`, ticari yayın kararı **NO-GO**. Ayrıntılar: [FINAL-INTEGRATION-20261221.md](docs/audits/FINAL-INTEGRATION-20261221.md).

### 2026-12-24T18:12:38.136992+03:00 · Codex · ADMIN-01 · REVIEW_REQUIRED

D:/fos-admin · codex/admin-01 · 2826ee7 → 68a3422 → c4acbf6 → e43460b. Draft PR #66. See [validation and open scope](docs/ADMIN-01-REPORT.md). No deployment or gate changes.


### 2026-12-25T21:55:00+03:00 · Antigravity · ADMIN-01-FIX · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-01` (`65c7209` → ADMIN-01-FIX) → [Taslak PR #66](https://github.com/skairipa08/FreightOS/pull/66). `main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı.
- **Kapsam:** `202612250001_admin_fie_fix` (değişmez gözlem anlık görüntüleri, idempotent yaşam döngüsü olayları, artımlı `fie_daily_rollup_v2`, silme yayılımı, `fie_dictionary_history_v2`, `fie_external_benchmarks_v1`), 14 kategori / 128 alt kategorili Türkçe ürün taksonomisi (`fie-taxonomy.ts`), çevrimdışı TÜİK/Eurostat/KGM adaptörleri (`fie-public-adapters.ts`), ayrı yetkili platform geneli `k >= 5` + fark korumalı analitik (`platform-overview`), rızalı GPS okuma (`gps-observations`), mutabakat ve operasyon panelleri, `İlan / Ton` geçişli yönlü harita ve sentetik 1920×1080 / 1440×900 ekran görüntüleri (`docs/screenshots/admin-01-fix/`).
- **Doğrulama:** `pnpm build` PASS (57 rota), `pnpm typecheck` PASS, `pnpm lint` PASS (0 hata), `pnpm test` `189/189` PASS, migration `36/36` (`freightos` + `freightos_test`), `security.integration.test.js` + `admin-fie-fix.integration.test.js` `2/2` PASS, `tests/e2e/admin.spec.ts` `2/2` PASS.
- **Açık sınırlar:** Aktif rezervasyon/sefer `1:1` kısıtı nedeniyle çok bacaklı kısmi teslim senaryosu şema genişlemesini bekler; canlı ticari GPS, PTV/HERE, kurumsal SaaS MRR/ARR ve `LIVE_DATA_PRODUCTION_GATE` kapalıdır. Ayrıntılar: [docs/ADMIN-01-FIX-REPORT.md](docs/ADMIN-01-FIX-REPORT.md).
- **Sonraki adım:** Kullanıcı incelemesinin ardından `ADMIN-02` (Veri ve Finansal Temel) sprintine geçilebilir.


### 2026-12-25T23:25:00+03:00 · Antigravity · ADMIN-02 · REVIEW_REQUIRED

- **Dal / Bağımlılık:** `codex/admin-02` (`1f67edf` → ADMIN-02, PR #66 bağımlı taslak PR). `main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı.
- **Kapsam:** `202612260001_admin_02_foundation` ileri migration'ı (uygulanmış checksum'lar korundu), `A02-01..05` P0 kapatmaları, `admin_domain_events_v1`, çift taraflı `corp_*` kurumsal finans defteri, `admin-saas-metrics.ts`, `admin-vehicle-taxonomy.ts`, `admin-foundation.ts`, `fie-analytics.ts` (outbox worker + per-metric privacy + true daily grain), sunucu tarafı UI filtreleri ve testler.
- **Doğrulama:** Migration `37/37`, `pnpm build`/`typecheck`/`lint` PASS, `pnpm test` `191/191` PASS, hedefli entegrasyon `3/3` PASS (`security`, `admin-fie-fix`, `admin-02`), `tests/e2e/admin.spec.ts` `2/2` PASS.
- **Ayrıntılar:** [docs/ADMIN-02-REPORT.md](docs/ADMIN-02-REPORT.md).


### 2026-12-25T23:40:00+03:00 · Antigravity · ADMIN-03 · REVIEW_REQUIRED

- **Dal / Bağımlılık:** `codex/admin-03` (`658d552` → ADMIN-03, PR #69 üzerine yığılı taslak PR). `main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı.
- **Başlatıcı:** `D:\fos-admin\START_ADMIN.cmd` / `STOP_ADMIN.cmd` → `http://localhost:3009/admin?demo=1` ve `http://localhost:3009/admin` (API `35781`, PostGIS `55781`).
- **Doğrulama:** Migration `38/38`, `pnpm build`/`typecheck`/`lint` PASS (0 hata), worker `3/3`, API unit `192/192`, hedefli entegrasyon `4/4` (`security`, `admin-fie-fix`, `admin-02`, `admin-03`), admin Playwright E2E `2/2`, sınırlı benchmark 200 ilan (`ingest 130ms`, `outbox 79ms`, `query 8ms`).
- **Ayrıntılar:** [docs/ADMIN-03-REPORT.md](docs/ADMIN-03-REPORT.md).


### 2026-12-25T23:55:00+03:00 · Antigravity · ADMIN-04 · REVIEW_REQUIRED

- **Dal / Bağımlılık:** `codex/admin-04` (`b3d1ace` → ADMIN-04, PR #70 üzerine yığılı taslak PR). `main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı.
- **Ana kök başlatıcıları:** `D:\FreightOS\{START,STOP,STATUS}_ADMIN.cmd` → `D:\fos-admin` (`3009` / `35781` / `55781`, ana `3000` korundu).
- **Doğrulama:** Migration `39/39`, `pnpm build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, entegrasyon `5/5`, Playwright admin E2E `2/2`, 1.000 ilan / 5 kiracı benchmark (`ingest 402ms`, `outbox 90ms`, `P50 0.63ms`, `P95 2.23ms`).
- **Ayrıntılar:** [docs/ADMIN-04-REPORT.md](docs/ADMIN-04-REPORT.md).


### 2026-12-26T00:05:00+03:00 · Antigravity · ADMIN-05 · REVIEW_REQUIRED

- **Dal / Yığın:** `codex/admin-05` (`c48bc52` → ADMIN-05, PR #71/#70/#69/#66 üzerine yığılı final taslak PR). `main` dalına birleştirme veya kapı aktivasyonu yapılmadı.
- **Karar:** Yerel Admin Kabulü **Koşullu GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Doğrulama:** Migration `40/40`, `build`/`typecheck`/`lint` PASS, worker `3/3`, API unit `192/192`, entegrasyon `6/6`, admin E2E `2/2`, başlatıcı yaşam döngüsü PASS (`3000` korundu).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T00:35:00+03:00 · Antigravity · ADMIN-05-FIX · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`c92912c` → ADMIN-05-FIX) → mevcut taslak **PR #72** (`main` dalına birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Kapatılan P0 Bulguları:** `F01` (gerçek `>= 3` noktalı `RouteSnapshot` GeoJSON segmentleri, demo/2-nokta hariç, `maplibre-atlas.tsx` `Gerçek Rota` vs isteğe bağlı `Şematik OD`), `F02` (ortak Decimal `queryValidatedReconciliation` + idempotent `2400 -> 4000` `recognize-deferred`), `F03` (`202612300001_admin_05_fix` çalışma zamanı `freightos.app_env` `is_test` + `fie_purge_expired_retention_v1()`), `F04` (`signals` son kapalı ay + `FRESH` kalp atışı/backlog yaşı + `SAVEPOINT` enjekte trigger rollback testi + `data-quality` birleştirme), `F05` (platform `page > 1` 400 + UI devre dışı + kanonik `filter_hash` + ayrık `truncated`/`hasSuppressedData` + 5+ kurum metrik bazlı bastırma).
- **Doğrulama:** Migration `41/41` (`freightos` + `freightos_test`), `pnpm build`/`typecheck`/`lint` PASS (0 hata), worker `3/3`, API unit `192/192`, admin entegrasyon `7/7` (`admin-05-fix`, `admin-05`, `admin-04`, `admin-03`, `admin-02`, `admin-fie-fix`, `security`), Playwright `tests/e2e/admin.spec.ts` `2/2`, `D:\FreightOS\STATUS_ADMIN.cmd` (`3000 DINLIYOR`), ekran görüntüsü `docs/screenshots/admin-05-fix/maplibre-real-vs-schematic.png`.
- **CI Durumu:** PR #71 (`c48bc52`): Quality 2/2 `SUCCESS`. PR #72 (`a0882a7`): Quality 2/2 `SUCCESS`.
- **Karar:** Yerel Admin Kabulü **GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T02:20:00+03:00 · Antigravity · ADMIN-05-FIX2 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`a0882a7` → `1a957b3`, PR #72, Quality **2/2 `SUCCESS`**).
- **Kapatılan P0 Bulguları:** `F06` (`missingCurrency` + büyük/küçük harf/boşluk normalizasyonu), `F07` (gerçek `routing.ts` `LIVE_PROVIDER` allowlist + `VERIFIED_TRUCK_ROUTE` + collinear/koordinat reddi + `fixture-road` sahte pozitifin kaldırılması), `F08` (`Database` `withAppEnvOption` havuz-güvenli GUC + `OperationsStore.write()` `set_config` + `POST /admin/domain-events` `ade_env_is_test_v1()` sızıntı kapatma), `F09` (`202612300002_admin_05_fix2` kısmi indeks + `FOR UPDATE SKIP LOCKED` sınırlı `fie_purge_expired_retention_v2(200)` + `FieOutboxWorker.tick()` otomatik çağrı), `F10` (temiz kurtarma turunda `last_error = NULL` temizliği + aktif hata koruma).
- **Doğrulama:** Migration `42/42` (`freightos` + `freightos_test`), `pnpm build`/`typecheck`/`lint` PASS (0 hata), worker `3/3`, API unit `192/192`, admin entegrasyon `7/7`, Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS (`3000 DINLIYOR`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T03:15:00+03:00 · Antigravity · ADMIN-05-FIX3 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`1a957b3` → `0408305`, PR #72, Quality **2/2 `SUCCESS`**).
- **Kapatılan Bulgular:** `F11` (`@freightos/contracts` `financeCurrency` enum + `unsupportedCurrency`), `F12` (`verifyCustomGatewayProvenance()` + `CUSTOM` doğrulanana kadar hariç; açık etiketli `sanitized-route-contract.fixture.json`, canlı yakalama `BLOCKED_EXTERNAL_PROVIDER`), `F13` (DB/yanıt/alternatif/bacak tam eşitliği ve sessiz fallback yasağı), `F14` (kalan `FAILED` outbox satırlarında — `attempts >= 5` ve gecikmeli `next_attempt_at > now()` — `last_error`/`DEGRADED` koruma), `F15` (çakışan `freightos.app_env` URL seçeneklerini temizleyen ve `%20` kodlayan `withAppEnvOption()`).
- **Doğrulama:** Migration `42/42` eşit, `pnpm build`/`typecheck`/`lint` PASS (0 hata), worker `3/3`, API unit `192/192`, entegrasyon `8/8`, Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS (`3000 DINLIYOR`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T03:25:00+03:00 · Antigravity · ADMIN-05-FIX4 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`0408305` → `7fe49e5`, PR #72, Quality **2/2 `SUCCESS`**).
- **Kapatılan Bulgular:** `F16/F17` (`CustomRoutingAdapter.calculateTruckLeg()` + `TruckRoutingEngine` gerçek çalışma zamanı kimlik/dataset/manifest/hex-checksum/lisans doğrulaması, `routeProvenanceEvidenceSchema` kalıcılığı, fail-closed `UNAVAILABLE`), `F18` (`null` dâhil tam `selectedAlternativeId` eşitliği ve belirsiz `isRecommended` reddi), `F19` (`routeCalculateResponseSchema.parse()` onaylı `FIXTURE_SYNTHETIC` sözleşme fixture'ı; sentetik `HERE/PTV + LIVE_PROVIDER` kaldırıldı; canlı ticari yakalama `BLOCKED_EXTERNAL_PROVIDER`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T03:45:00+03:00 · Antigravity · ADMIN-05-FIX5 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`7fe49e5` → ADMIN-05-FIX5) → mevcut taslak **PR #72** (`main` birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Kapatılan Bulgular:** `F20` (`config.ts`/`routing.ts` out-of-band güven çıpaları `CUSTOM_ROUTING_EXPECTED_*`, eksik çıpa fail-closed `UNAVAILABLE`, genel `COMMERCIAL_LICENSED`/`ENTERPRISE_LICENSED` reddi), `F21` (her bacakta `provenanceEvidence`, çok bacaklı veri seti değişimi reddi `MULTI_LEG_PROVENANCE_MISMATCH`), `F22` (`routeCalculateResponseSchema.safeParse()` ve eksik/boş/yanlış tipli `selectedAlternativeId` reddi).
- **Doğrulama:** Migration `42/42` eşit, `pnpm build`/`typecheck`/`lint` PASS (0 hata), worker `3/3`, API unit `192/192`, entegrasyon `8/8` (`F01..F22`), Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS (`3000 DINLIYOR`), `SECRET_SCAN_CLEAN`.
- **Karar:** Yerel Admin Kabulü **GO (yeni HEAD CI doğrulanmalı)** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T04:40:00+03:00 · Antigravity · ADMIN-05-FIX6 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`1f5f0ed` → ADMIN-05-FIX6, önceki HEAD Quality **2/2 `SUCCESS`**: `51872275561`, `51872282914`) → mevcut taslak **PR #72** (`main` birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Kapatılan Bulgular:** `F23` (`CUSTOM_ROUTING_ALLOWED_LICENSES` sabit lisans kaydının dışına genişletilemez; `CONFIGURED_LICENSE_NOT_PERMITTED` + `reasons.length === 0` `trustAnchorVerified` koşulu), `F24` (üçlü güven çıpası `gatewayIdentity`/`datasetId`/SHA-256 `datasetChecksum` zorunlu; gerçek `readConfig()` → `RoutingService` testi), `F25` (`/truck-routes` ↔ `/health`+`/provenance` TOCTOU `datasetId`/`SHA-256`/`datasetVersion` bağ doğrulaması ve bacaklar arası `datasetVersion` eşitliği), `F26` (64-hex SHA-256 zorunlu; MD5 yalnızca bilgilendirici), `F27` (uzak `CUSTOM` ağ geçitlerinde HTTPS zorunluluğu, `allowInsecureLoopback` fail-closed `false`, remote HTTP bearer-token engeli) + `.env.example` güncellemesi.
- **Doğrulama:** Migration `42/42` eşit, `pnpm build`/`typecheck`/`lint` PASS (0 hata), `@freightos/routing` typecheck PASS, worker `3/3`, API unit `192/192`, 10 hedefli paket (`29/29` alt test: `ld02-custom-valhalla.unit` `4/4`, `routing.unit` `15/15`, `admin-05-fix` `1/1` `F01..F27`, `admin-05..02` `4/4`, `admin-fie-fix` `1/1`, `security` `1/1`, `sprint-fix-04-closure` `3/3`), Playwright `tests/e2e/admin.spec.ts` `2/2`, başlatıcı yaşam döngüsü PASS (`3000`/`3001` korundu), `NO_SECRET_MATCHES`.
- **Karar:** Yerel Admin Kabulü **GO (yeni HEAD CI doğrulanmalı)** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T04:55:00+03:00 · Antigravity · ADMIN-05-FIX7 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`a5c8305` → ADMIN-05-FIX7, önceki HEAD Quality **2/2 `SUCCESS`**: `51878276062`, `51878282222`) → mevcut taslak **PR #72** (`main` birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Kapatılan Bulgular:** `F28` (`build_dataset.py` ve `gateway.py` değişmez `datasetVersion`, 64-hex `osmSha256` ve kilitli `/truck-routes` sözleşmesi), `F29` (`/health` + `CustomGatewayHealth` + `providers.ts` `osmSha256`, `verifyCustomGatewayProvenance()` yalnızca `osmSha256` alanlarını doğrular; `osmMd5` bilgilendirici), `F30` (manifest/activePointer/health/route tam `datasetVersion` eşitliği; bağımsız onay olmadan rota sürümü reddedilir), `F31` (`ADMIN-05-REPORT.md`, `AGENT_HANDOFF.md`, `FEATURE_STATUS.md`, `PROJECT_STATUS.md`, `CHANGELOG.md` ve PR #72 güncellemesi).
- **Doğrulama:** Migration `42/42` eşit, `pnpm build`/`typecheck`/`lint` PASS (0 hata), Python gateway `11/11` (`0.614s`), worker `3/3`, API unit `192/192`, 10 hedefli paket (`29/29` alt test; gerçek Python `gateway.py` → `CustomRoutingAdapter` → `TruckRoutingEngine` testi dâhil), Playwright `tests/e2e/admin.spec.ts` `2/2` (`3.8s`), başlatıcı yaşam döngüsü PASS (`3000`/`3001` korundu, `3009`/`35781` serbest), `NO_SECRET_MATCHES`.
- **Karar:** Yerel Admin Kabulü **GO (yeni HEAD CI doğrulanmalı)** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T05:15:00+03:00 · Antigravity · ADMIN-05-FIX8 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`2314974` → ADMIN-05-FIX8, önceki HEAD Quality **2/2 `SUCCESS`**: `51880348194`, `51880351939`) → mevcut taslak **PR #72** (`main` birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Kapatılan Bulgular:** `F32` (kanonik routing artifact SHA-256 manifesti `artifactFiles`/`artifactSha256`, `activate_dataset`/`rollback_dataset`/`GatewayState.reload()` gerçek dosya baytı doğrulaması, güven çıpasının `artifactSha256` alanına bağlanması ve kaynak PBF `osmSha256`'nın bilgilendirici ayrımı, `.env.example` güncellemesi), `F33` (sıkı boş olmayan string `health.datasetVersion` ve 4'lü tam eşitlik), `F34` (rapor/FEATURE_STATUS/PROJECT_STATUS/CHANGELOG/AGENT_HANDOFF/PR #72 senkronizasyonu; stub-actor HTTP gateway sözleşme testleri ile gerçek Valhalla 3.9.3 çalışma zamanı testi açıkça ayrıldı).
- **Doğrulama:** Migration `42/42` eşit, `pnpm build`/`typecheck`/`lint` PASS (0 hata), Python gateway (`stub actor`) `11/11` (`0.679s`), worker `3/3`, API unit `192/192`, 10 hedefli paket (`29/29`: `admin-05-fix` `F01..F33` stub-actor HTTP sözleşme + `sprint-fix-04-closure` gerçek yerel Valhalla 3.9.3 testi dâhil), Playwright `tests/e2e/admin.spec.ts` `2/2` (`4.0s`), başlatıcı yaşam döngüsü PASS (`3000`/`3001` korundu, `3009`/`35781` serbest), `NO_SECRET_MATCHES`.
- **CI Durumu:** `73174fe` Quality **2/2 `SUCCESS`** (`51882132481`, `51882137726`).
- **Karar:** Yerel Admin Kabulü **GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-05-REPORT.md](docs/ADMIN-05-REPORT.md).


### 2026-12-26T05:35:00+03:00 · Antigravity · ADMIN-05 Phase A (F35..F38) · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-05` (`73174fe` → Phase A `F35..F38`) → mevcut taslak **PR #72** (`main` birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Kapatılan Bulgular:** `F35` (`_scan_dir_safe` non-following traversal: symlink dizin/dosya, kırık symlink, özel dosya girişleri ve beklenmeyen dosyalar reddedilir), `F36` (`mjolnir.tile_dir` katı doğrulama; mutlak yol, `../` ve bozuk yapılandırma reddedilir), `F37` (paylaşılan kanonik `resolve_contained_dataset_dir()` + `is_relative_to()`; kardeş dizin önek karışıklığı `/data` vs `/data-evil` engellendi), `F38` (`73174fe` Quality **2/2 `SUCCESS`** bağlantılarıyla tüm rapor/handoff belgeleri senkronize edildi).
- **Doğrulama:** Python gateway (`stub actor`) **12/12 PASS**; `4f45ef8` uzak Quality CI **2/2 `SUCCESS`** (`51884096346`, `51884102793`).


### 2026-12-26T05:45:00+03:00 · Antigravity · ADMIN-06 · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-06-founder-analytics` (taban: `codex/admin-05` `4f45ef8` / PR #72) → stacked draft **PR #73** (`main` birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Kapsam:** `202612310001_admin_06_membership_history` (43. migration; append-only `admin_membership_history_v1`), çift-yetkili/MFA `GET /api/v1/admin/founder-analytics`, `/admin/analytics` (12 KPI, 12 SVG/CSS grafik, detay tabloları, öz-denetim, metodoloji), ekran görüntüleri (`docs/screenshots/admin-06/`).
- **İnceleme Düzeltmeleri:** (1) `LEFT JOIN` para birimi sızıntısı (`999 EUR` → `TRY`), `revMonthly` kurucu-fonlu gider ve `founderFinancing` `2800`/`3000` muhasebe hataları düzeltildi; (2) `"current"` etiket kırpılması, Grafik 12 oranı, `padR` ve tablo genişlikleri düzeltildi.
- **Doğrulama:** Migration `43/43`, `build` (web 58/58), `typecheck` 12/12, `lint` 0 hata, Python `12/12`, worker `3/3`, API unit `192/192`, 11 hedefli paket (`30/30`), Playwright E2E `4/4` (cila sonrası `admin-analytics` `2/2`), başlatıcı PASS (`3000`/`3001` korundu), `NO_SECRET_MATCHES`.
- **Karar:** Yerel inceleme **GO** · Üretim/Pilot **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-06-REPORT.md](docs/ADMIN-06-REPORT.md).


### 2026-12-26T14:46:00+03:00 · Antigravity · ADMIN-07 Founder Analytics & Financial Command Center · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-06-founder-analytics` → mevcut taslak **PR #73** (`codex/admin-05` tabanı korundu; `main` birleştirme, dağıtım veya kapı aktivasyonu yapılmadı).
- **Yapılanlar:** 21st.dev MCP (`id 33507` Layro Charts & KPI Cards) yapısından esinlenerek FreightOS tasarım token'larıyla 7 sekmeli `/admin/analytics` arayüzü (`types.ts`, `charts.tsx`, `analytics.css`, `page.tsx`), `founder-analytics-v2` API (`environment`, `NO_DATA`, üyelik/segment mutabakatı, `yoy`, `waterfall`, `bySource`/`byCustomer`, `bySupplier`/`paidVsUnpaid`/`byMonthByAccount`, `otherCurrenciesBreakdown`, `cohortRetention`, `newVsReturning`, `churn`) ve genişletilmiş güvenlik/finans testleri tamamlandı.
- **Doğrulama:** Migration `43/43` eşit (`freightos` boş `0` satır, `freightos_test` test fikstürleri); `api tsc` / `api lint` PASS; `web build` **58/58** / `eslint src/app/admin/analytics/` PASS; `admin-06-founder-analytics.integration.test.js` **PASS** (bayat MFA `403` ve devre dışı admin `401` dâhil); Playwright `admin-analytics.spec.ts` **3/3 PASS** (`1440×900`, `1920×1080`, `390×844` yatay taşma yok); `CLEAN_NO_UNSAFE_SINK`.
- **Karar:** Yerel geliştirme & inceleme **GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-07-REPORT.md](docs/ADMIN-07-REPORT.md).


### 2026-12-26T15:08:00+03:00 · Antigravity · ADMIN-08 Final Admin Console & Consolidation · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-final-console` (`origin/main` üzerine `ADMIN-01..07` tam doğrusal zincir) → tek final PR (`main`'e birleştirme, dağıtım veya kapı aktivasyonu yapılmadı). PR #67/#68 ve diğer worktree'lere dokunulmadı.
- **Yapılanlar:** `/admin` ve `/admin/analytics` tek birleşik kenar çubuklu konsolda (10 gerçek modül, erişilebilir mobil çekmece, lazy-loaded 7 sekmeli `FounderAnalyticsView`, `/admin/analytics` sorgu korumalı redirect) birleştirildi. `qtd` dönemi, `marginReconciliation` (`44.23%` tahakkuk vs `35.56%` MRR paydaları), `financialReconciliation` (`Prisma.Decimal`), `BigInt` kuruş bazlı `AR - AP` ve `Decimal` sıralama eklendi.
- **Doğrulama:** Migration **43/43** eşit (`freightos` boş, `freightos_test` fikstür); API `tsc`/`lint`/birim+entegrasyon **6/6 PASS**; Web `eslint`/`next build` **58/58**; Playwright E2E `admin.spec.ts` + `admin-analytics.spec.ts` **5/5 PASS** (4 viewport + mobil çekmece + `NO_DATA` + `403`); `CLEAN_NO_UNSAFE_SINK`.
- **Karar:** Final PR incelemesi **GO** · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-08-REPORT.md](docs/ADMIN-08-REPORT.md).


### 2026-12-26T15:36:00+03:00 · Antigravity · ADMIN-08-FIX Independent Audit Corrections · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-final-console` → mevcut taslak **PR #76** (`main`'e birleştirme, dağıtım veya kapı aktivasyonu yapılmadı). Superseded PR **#66** (ve `#69–#73`) kapatıldı; PR `#67`/`#68` dokunulmadı.
- **Kapatılan Bulgular:** (1) `q.segment` tüm üyelik, tarihçe, büyüme, defter, `refundRow`, `revByOrgRows` ve abonelik sorgularına uygulandı; atanmamış platform satırları ayrı raporlandı; (2) `unfilteredCompanyLedger` ile gider filtresinin SaaS birim ekonomisini bozması engellendi; (3) `SAAS`/`USAGE`/`OTHER` gelir filtreleri ve kategori-özel iade mutabakatı düzeltildi (zorlama `true` / sabit `'0.00'` kaldırıldı); (4) `activePaidOrgs`/`freeOrgs` para biriminden bağımsız ayrıldı (`activePaidOrgsInCurrency` eklendi); (5) bağımsız Hesap `1000` defter bakiyesi ve `unpostedCashDateLinesCount` kontrolü eklendi (`formulaIdentities` vs `independentReconciliations`); (6) `admin_membership_history_v1` sorgularında dahili admin dışlandı; (7) `founder-analytics-view.tsx` `currentRequestKey`/`loadedKey`/`errorState` bayat-veri koruması eklendi; (8) `infrastructure/admin-dev.ps1` doğrudan Google Chrome başlatacak şekilde güncellendi.
- **Doğrulama:** Migration **43/43** (`freightos` ve `freightos_test`), PowerShell AST OK, API `typecheck`/`tsc`/`lint` **0 hata**, Web `eslint`/`next build` **58/58 PASS**, API birim+entegrasyon **6/6 PASS** (`freightos_test` üzerinde gerçek `cash_date IS NULL` kalıntıları bağımsız kontrolde `VARIANCE` olarak yakalandı), Playwright E2E **6/6 PASS**, `SECRET_SCAN_CLEAN`.
- **Karar:** Final PR #76 kurucu onayına hazır (**GO**) · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).
- **Ayrıntılar:** [docs/ADMIN-08-REPORT.md](docs/ADMIN-08-REPORT.md).


### 2026-12-26T16:40:00+03:00 · Antigravity · ADMIN-08-FIX2 Final Independent Audit · REVIEW_REQUIRED

- **Dal / PR:** `codex/admin-final-console` (`d619879` tabanı) → mevcut taslak **PR #76** (`main` birleştirme, dağıtım veya kapı aktivasyonu yok; PR `#67`/`#68` dokunulmadı).
- **Kapatılan 10 Bulgu:** (1) `computeSaasMetrics()` `periodMonths` aylık normalizasyonu (MRR marjı); (2) `netBurnRate` ve `runwayMonths` dönem süresine göre aylık normalizasyon (`MTD`/`QTD`/`last_12m`); (3) `COMPANY_WIDE` birim ekonomisi kapsamı (subs + newPayingCustomers + COGS/OPEX/S&M/nakit uyumlu); (4) `PLATFORM_WIDE` nakit akışı + `cash_date` bazlı çok kurumlu iade tekilleştirmesi (`segmentScopedRevenueRefunds` ayrı); (5) `admin-06-founder-analytics.integration.test.js` `scripts/test-database.cjs` sonuna `RUN_DB_INTEGRATION_TESTS: 'true'` ile eklendi; (6) `custom` eksik/ters tarih aralığında eski verilerin gizlenmesi ve bekleme bandı; (7) `userTotals` dahili admin dışlama ve `isEmptyDb` hizalaması; (8) `t.after` ile değiştirilebilir fikstür temizliği (append-only kayıtlar korundu); (9) `admin-dev.ps1` `/freightos` DB adı kontrolü; (10) `ADMIN-08-REPORT.md` eski mutabakat ifadesinin düzeltilmesi.
- **Karar:** CI doğrulaması sonrası PR #76 kurucu onayına hazır (**GO**) · Üretim/Pilot Yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).


### 2026-12-26T21:14:00+03:00 · Antigravity · ADMIN-08-FINAL-CLOSURE · COMPLETED

- **Dal / PR:** `codex/admin-final-console` (`7511b189` tabanı) → **PR #76** (`main` dalına squash-merge için kurucu onayı alındı; PR `#67`/`#68` dokunulmadı).
- **Son P1 Düzeltmesi:** `entry_cash` CTE ile `2800`/`3000` finansman girişleri, geri ödemeleri ve nakit dışı dönüşümleri `operatingNetCashFlow` dışına alındı; `computeSaasMetrics()` `netBurnRate`/`runwayMonths` artık yalnızca faaliyet net nakit akışını kullanır. `cashFlow.netCashFlow` ve Hesap `1000` mutabakatı değişmedi. `GBP` regresyon testi (+10k finansman, -2k geri ödeme, 1k nakit dışı dönüşüm, -3k faaliyet gideri → toplam `+5k`, faaliyet `-3k`, pozitif yakım hızı & runway) eklendi.
- **Kapanış:** `ADMIN-01` → `ADMIN-08` kapatıldı; `LIVE_DATA_PRODUCTION_GATE=false`.

### 2026-12-26T15:52:00+03:00 · Antigravity · Finance Intelligence Center (`feat/finance-intelligence-center`) · REVIEW_REQUIRED

- **Dal / Taban:** `feat/finance-intelligence-center` (taban `2826ee7`, `origin/main` = PR #55).
- **Yapılanlar:** P0/P1 finans hataları giderildi (`MAINT`/`TYRE` normalizasyonu, `getTripEstimatedVsActual` karışık para birimi/FX koruması, `FxRateRecord` köprüsü, `bookedFxRate` gerçekleşen kur farkı, `CustomerRecord` FK + güvenli backfill, `ACCOUNTANT` salt okuma görünürlüğü, sessiz `take` kesmesinin kaldırılması). `202612260001_finance_intelligence_center` migration'ı (`FinanceBudget`, `FinanceShipmentCost`, `PeriodFixedCost`, `ValueLedgerEvent`) eklendi. `/api/v1/finance/{context,fleet/*,shipper/*,value-ledger/*}` servisleri, Excel/PDF dışa aktarım, deterministik finansal uyarılar ve tekil birleşik `FinanceWorkspace` UI (TR/EN/DE, koyu/açık tema, mobil uyumlu) teslim edildi.
- **Doğrulama:** `@freightos/{contracts,cpie,documents,matching,routing}` + `api` + `web` build (`56/56`), strict `typecheck`, `eslint` (`api` & `web`, 0 hata), `pnpm --filter api test` (`194/194 PASS`), `scripts/test-upgrade.cjs` (`35/35` migration clean + staged upgrade `PASS`), PostGIS entegrasyon (`finance-intelligence` `4/4`, `pr06` `2/2`, `documents` `11/11`, `finance` doğrulanıyor).
- **Açık Kapılar:** `LIVE_DATA_PRODUCTION_GATE=false`; tarayıcı tam E2E regresyonu ve `origin/main` inceleme onayı bekleniyor. Ayrıntılar: [docs/FINANCE_INTELLIGENCE_CENTER.md](docs/FINANCE_INTELLIGENCE_CENTER.md).

### 2026-12-26T16:54:00+03:00 · Antigravity · PR #77 Bağımsız Denetim Düzeltmesi (Prompt 1/3) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`main` içine birleştirilmedi).
- **Migration:** `202612260002_invoice_payments_ledger` (36. migration: `DocumentInvoicePayment` denetlenebilir ödeme defteri, `ReceivableInvoice.documentInvoiceId` kısmi tekil FK bağı, `AuditAction.INVOICE_PAYMENT_REVERSED`).
- **Düzeltmeler:**
  1. Filo kârlılığı (`finance-fleet.ts`): `transactionOn` kesmesi kaldırılarak seçilen seferlerin tüm aktif `FinanceEntry` kayıtları yüklendi; kanonik `entrySignature` ile bayat/eksik mutabakat doğrulaması eklendi (`PARTIAL` kapsam ve `null` faaliyet kârı).
  2. Sabit gider havuzu (`finance-intelligence-rules.ts`, `finance-fleet.ts`): `skippedDuplicatePool` filo toplamından çıkarıldı; `sum(groups.knownTotalCost) + unallocatedPeriodFixedCost === overview.knownTotalCost` değişmezi doğrulandı.
  3. Gerçek nakit akışı (`document-reconciliation.ts`, `documents-controller.ts`): Ödeme tarihleri `DocumentInvoicePayment.paidOn` ile kalıcı, idempotent ve terslenebilir hale getirildi (`GET /finance/invoices/:id/payments`, `PATCH /finance/invoices/:id/payments/:paymentId/reversal`). Tarihsiz geçmiş `paidAmount` uydurulmadan `undatedHistoricalCashPaid/Collected` olarak ayrıldı; `ReceivableInvoice` ↔ `DocumentInvoice` tekilleştirildi.
  4. Value Ledger & ROI (`finance-value-ledger.ts`): Doğrudan `VERIFIED_SAVING` açılışı kapatıldı (`BILLING_ENTRY` destekli `PLATFORM_FEE_COST` hariç). `verifyEvent` kaynak türüne özgü doğrulama yapar (`WAIT_DISPUTE`, `MANUAL_EVIDENCE`, `BOOKING`, `INVOICE`, `ROUTE_SNAPSHOT`). `monthlyRoi` tekil `BillingEntry.id` bazlı çift sayım önlemi, tüm `monthlySeries` ayları için tarihsel ücretler ve tarihli FX dönüşüm/uyarılarıyla düzeltildi.
  5. Gönderici & bütçe doğruluğu (`finance-shipper.ts`): Çoklu `CONFIRMED` rezervasyonda `AMBIGUOUS_BOOKING`, `NET`/`GROSS` çakışmasında `TAX_BASIS_MISMATCH`, eksik FX'te `fxMissing: true`, `uninvoicedAgreedTotal` ayrımı, gerçek ay sonu günü (29/30/31) ve `CARRIER_OPEX` için yalnızca filo işletme giderleri uygulandı.
  6. Arayüz ve demo izolasyonu (`finance-workspace.tsx`, `finance-fleet-views.tsx`, `finance-shipper-views.tsx`, `finance-value-ledger-view.tsx`): Sabit `'TRY'` kaldırılıp `ctx.currency` varsayılanına geçildi; kamu demosu (`demo === true`) yalnızca `sessionStorage` bağdaştırıcısına ve `Finance` başlığına yalıtıldı.
- **Doğrulama:** `pnpm build` (8/8, `web` 56/56), `pnpm typecheck`, `pnpm lint`, `pnpm test` (`195/195 PASS`), `scripts/test-upgrade.cjs` (`36/36` + `35. -> 36.` `PASS`), Docker PostGIS entegrasyon (`20/20` dosya, `finance-intelligence` `7/7 PASS`, 1 Valhalla testi CI/yerel konteyner yokluğu nedeniyle skipped), `pnpm test:e2e` (`42/42 PASS`, `workspace.spec.ts` ve `design-lock.spec.ts` dahil), `pnpm test:e2e:backend` (`11/11 PASS`, yeni kimlik doğrulamalı `tests/backend/finance-center.spec.ts` dahil).
- **Kalan Blokajlar:** `LIVE_DATA_PRODUCTION_GATE=false` (canlı `TCMB_FX` senkronizasyonu ve dış sağlayıcı anahtarları); Prompt 2/3 & 3/3 kapsamındaki ek derinleştirme ve inceleme onayı. Ayrıntılar: [docs/FINANCE_INTELLIGENCE_CENTER.md](docs/FINANCE_INTELLIGENCE_CENTER.md).

### 2026-12-26T21:39:00+03:00 · Antigravity · PR #77 Finansal Bütünlük, Ödeme Defteri UI & UX (Prompt 2/3) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`main` içine birleştirilmedi). Önceki `7b08dab` için GitHub Actions `Quality` işleri `51957320641` (PR) ve `51957317070` (push) **SUCCESS** tamamlandı.
- **Migration:** `202612260003_invitation_role_accountant` (**37. migration**: PostgreSQL `InvitationRole` enum'una `ACCOUNTANT` eklendi).
- **Yapılanlar:**
  1. **Value Ledger matematiksel izlenebilirlik (`finance-value-ledger.ts`, `finance-intelligence-rules.ts`):** `BILLING_ENTRY` platform ücretleri doğrudan gerçek `payload` üzerinden türetiliyor (sahte tutar/para birimi reddediliyor). `verifyEvent` tüm kaynak türlerinde (`INVOICE`, `BOOKING`, `ROUTE_SNAPSHOT`, `MATCHING_SNAPSHOT`, `PILOT_DECISION`, `WAIT_DISPUTE`, `MANUAL_EVIDENCE` [`VERIFIED` belge]) finansal yeniden hesaplama ve para birimi eşleşmesi zorunlu kılıyor. `monthlyRoi` çift sayım hatası giderildi: yalnızca `VERIFIED` `PLATFORM_FEE_COST` kayıtları `ledgerFees` toplamına girip eşleşen `BillingEntry` kaydını bastırır.
  2. **Shipper bütünlüğü (`finance-shipper.ts`):** Keyfi `bookings[0]`/`take: 1` kaldırıldı; çoklu `CONFIRMED` rezervasyonda `AMBIGUOUS_BOOKING`, farklı yük/rezervasyon/taşıyıcı (`BOOKING_FREIGHT_MISMATCH`, `INVOICE_BOOKING_MISMATCH`, `INVOICE_FREIGHT_MISMATCH`, `INVOICE_CARRIER_MISMATCH`) bağlantıları reddediliyor. `freight.currency` tutarlarının `input.currency` olarak yeniden etiketlenmesi engellendi (`CURRENCY_MISMATCH_FX_UNAVAILABLE`).
  3. **Cash Flow tarihsel FX ve tekilleştirme (`finance-fleet.ts`):** Tarihsiz geçmiş ödemeler bugünün kuruyla çevrilmiyor (`undatedHistoricalByCurrency`, `unresolvedHistoricalCount`, `UNDATED_HISTORICAL_FX_UNAVAILABLE`). `ReceivableInvoice` ↔ `DocumentInvoice (RECEIVABLE)` tekilleştirmesi karşı taraf duyarlı hale getirildi.
  4. **Eşzamanlılık ve Ödeme Defteri UI (`document-reconciliation.ts`, `documents.ts`, `documents-api.ts`, `reconciliation-disputes.tsx`):** `recordPayment`/`reversePayment`/`voidInvoice` içine `SELECT ... FOR UPDATE` satır kilidi eklendi. Her fatura için açılır **Ödeme Defteri**, zorunlu gerekçeli **Ters Kayıt** onay penceresi, `OWNER`/`ADMIN`/`ACCOUNTANT` kısıtları ve tam sorgu yenilemesi eklendi.
  5. **Davet edilebilir `ACCOUNTANT` rolü (`packages/contracts/src/accounts.ts`, `organization-management.ts`, `accounts/i18n.tsx`, `accounts/management.tsx`):** Gerçek davet akışında bulunan `400` açığı kapatılarak `ACCOUNTANT` rolü davet edilebilir ve ekip rolü olarak atanabilir hale getirildi.
- **Doğrulama:** `pnpm build` (8/8, `web` 56/56), `pnpm typecheck` (12/12), `pnpm lint` (2/2), `pnpm test` (`3/3` + `195/195`), `scripts/test-upgrade.cjs` (`37/37`), Docker PostGIS entegrasyon (`20/20` dosya, `finance-intelligence` `10/10 PASS`, 1 Valhalla testi skipped), `pnpm test:e2e` (`42/42 PASS`), backend Playwright E2E (`finance-center`, `finance`, `accounts`, `documents` `4/4 PASS` — ödeme defteri tersleme UI ve davet edilmiş `ACCOUNTANT` salt okuma + `403` dahil; `consolidation.spec.ts` yerel çalıştırmada `125s` timeout verdi, Linux CI çalıştırmasında izlenmeli).
- **Kalan Blokajlar:** `LIVE_DATA_PRODUCTION_GATE=false`, canlı `TCMB_FX` ve ticari rota/hava/toll anahtarları; Prompt 3/3 kapsamı ve PR #77 inceleme onayı.

### 2026-12-26T21:59:00+03:00 · Antigravity · PR #77 Final Maksimizasyon, Entegrasyon & Kabul (Prompt 3/3) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`origin/main` `9d56a07` → merge commit `21eb81b`; `main` içine birleştirilmedi, force-push yok).
- **Toplam Migration:** **46** (`34` temel + `9` Admin + `3` Finance; `35→36` ve `origin/main 43→46` yükseltmeleri doğrulandı).
- **Kapatılanlar:** Value Ledger kanonik sunucu dedupe (`sourceKind:sourceId`), counterfactual `ESTIMATED` koruması (`ROUTE_SNAPSHOT`/`MATCHING_SNAPSHOT`/`PILOT_DECISION`/`BOOKING`), fatura tabanlı `INVOICE`/`MANUAL_EVIDENCE` doğrulaması, `BILLING_ENTRY` fee-only ve `FX_UNAVAILABLE` ROI; Shipper tekil `comparableRows` agregasyon değişmezleri, `currency`/`taxBasis` değişmezliği, `PAYABLE` fatura yönü ve rezervasyon snapshot fiyatı; Fleet bağımsız `DocumentInvoice (RECEIVABLE)` yaşlandırması ve eksik vade uyarısı; UI Profitability Waterfall köprüsü, satır içi bütçe düzenleme ve TR/EN/DE mesajlar; 6 gerçek kimlik doğrulamalı ekran görüntüsü (`docs/screenshots/finance-center/`).
- **Doğrulama:** `pnpm install --frozen-lockfile`, `pnpm build` (8/8, `web` 58/58), `pnpm typecheck` (12/12), `pnpm lint` (2/2), `pnpm test` (`3/3` + `201/201`), `scripts/test-upgrade.cjs` (`46/46` + `35→36` + `43→46`), PostGIS entegrasyon (`26/26`, `finance-intelligence` `11/11`, `pr05` `2/2`, `pr06` `2/2`, `admin-06` `PASS`), backend E2E (`11/11`, `consolidation.spec.ts` `11.9s` çözüldü!), public/Admin E2E (`49/49`).
- **Bağımlılık Denetimi:** `exceljs@4.4.0 > unzipper@0.10.14` (`GHSA-2756-j7rr-9464`, mevcut bağımlılık, ayrı PR ile güncellenmeli).
- **Tamamlanma:** Yerel fonksiyonel **`%94.1`** (`16/17`), toplam planlanan kapsam **`%88.9`** (`16/18`), üretim **`NO-GO`** (`LIVE_DATA_PRODUCTION_GATE=false`). Ayrıntılar: [docs/FINANCE_CENTER_FINAL_ACCEPTANCE.md](docs/FINANCE_CENTER_FINAL_ACCEPTANCE.md).

### 2026-12-26T22:25:00+03:00 · Antigravity · PR #77 Bağımsız Denetim Düzeltmeleri (P0/P1/P2 Remediation) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`9f35b6f` üzerine; önceki `9f35b6f` Quality CI: Push `51993702585` ve PR `51993705331` **SUCCESS**; `main`'e birleştirilmedi).
- **Yeni Migration:** `202612310002_value_ledger_active_unique` (**47.** migration — `ValueLedgerEvent_active_org_dedupe_uidx` aktif-kayıt kısmi tekil indeks; geçmiş checksum'lara dokunulmadı).
- **Kapatılan Bulgular:** `MANUAL_EVIDENCE` `.abs()` kaldırıldı ve `sourceId`/`INVOICE:<id>` bağlandı; `upsertShipmentCost` `RECONCILED` ve manuel `invoicedAmount` engeli + para birimi bypass kaldırılması + `POST /finance/shipper/shipments/:id/reconcile`; `INVOICE` `DISPUTED`/yalın `VOIDED` reddi; `BOOKING` `VERIFIED` benchmark belgesi + aktif `PAYABLE` fatura şartı; `PILOT_DECISION`/`BOOKING`/`MANUAL_EVIDENCE` yetkili tarih türetimi ve `entrySignature` tazeliği; dönem-bazlı `missingFxByPeriod` ROI; Gönderici `actualSpending` (`0,00 ₺`) vs `committedSpending` (`45.000,00 ₺`) vs `totalExposure` (`45.000,00 ₺`) ayrımı ve faturalı paydalar; `discoverCandidates` kanonik anahtarlar; `pnpm.overrides` ile `exceljs@4.4.0>unzipper: 0.12.5` (`GHSA-2756-j7rr-9464` kapandı, `uuid@8.3.2` moderate açık).
- **Not:** Önceki Codex incelemesi kullanım limiti nedeniyle tamamlanamamıştır.
- **Doğrulama:** `build` (8/8, `web` 58/58), `typecheck` (12/12), `lint` (2/2), `test` (`3/3 + 201/201`), ExcelJS export (`EXCEL_OK 7480`), `test-upgrade.cjs` (`47/47` + `35→36` + `43→47`), `finance-intelligence` (`12/12`), `finance`/`documents`/`admin-06` (`16/16`), `test-database.cjs browser` (`11/11`). Yeni `shipper-finance-dark-1440x900.png` görsel olarak doğrulandı.

### 2026-12-27T04:30:00+03:00 · Antigravity · PR #77 Final Audit Fix (Kalan P0/P1 Bulgular) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`54a4447` üzerine; önceki `54a4447` Quality CI: Push `51996911142` ve PR `51996916814` **SUCCESS**; `main`'e birleştirilmedi).
- **Yeni Migration:** `202612310003_trusted_baseline_and_corrections` (**48.** migration — `Document.verifiedAmount/Currency/TaxBasis`, `DocumentInvoice.originalInvoiceId/isCreditNote`, `FinanceShipmentCost.baselineDocumentId/correctionDocumentId/correctionInvoiceId/correctionType/reconciledAt/reconciledById`).
- **Kapatılan Bulgular:** Paylaşılan `finance-evidence-rules.ts` (tahsis fallback engeli, birebir rezervasyon/taşıyıcı bağı, güvenilir baseline belge tutarı/kuru/vergi bazı/`DocumentLink` doğrulaması, `originalInvoiceId` düzeltme bağı); `MANUAL_EVIDENCE` `agreedAmount` fallback kaldırıldı; `upsertShipmentCost` `RECONCILED_IMMUTABLE` + atomik `POST /finance/shipper/shipments/:id/correct` (`FOR UPDATE`, `VERIFIED` Value Ledger tersleme); rezervasyonsuz ilanlar `PLANNED_OPPORTUNITY` olarak taahhüt ve maruziyetten ayrıldı (`₺0,00` fiili, `₺0,00` taahhüt, `₺45.000,00` planlanan); `FINANCE_CENTER_FINAL_ACCEPTANCE.md` çelişkilerden arındırıldı.
- **Doğrulama:** `build` (8/8, `web` 58/58), `typecheck` (12/12), `lint` (2/2), `test` (`3/3 + 201/201`), Excel/PDF export (`EXPORT_OK 7482 1592`), `test-upgrade.cjs` (`48/48` + `35→36` + `43→48`), `finance-intelligence` (`12/12`, G1–G5 adversarial + eşzamanlı yarış dahil), `test-database.cjs browser` (`11/11`), Web/Admin/Design-Lock/Finance-Center E2E (`29/29`), `pnpm audit --prod` (**0 high**, **1 moderate**: `uuid@8.3.2` `GHSA-w5hq-g745-h8pq`). Yeni `shipper-finance-dark-1440x900.png` görsel olarak doğrulandı.

### 2026-12-27T05:00:00+03:00 · Antigravity · PR #77 İkinci Bağımsız Denetim Düzeltmeleri (P0/P1) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`69ca0e1` üzerine; önceki `69ca0e1` Quality CI: Push `52038248586` ve PR `52038253715` **SUCCESS**; `main`'e birleştirilmedi).
- **Kapatılan Bulgular:** `POST /api/v1/documents/:id/verify` ve `DocumentView` finansal meta veri (`verifiedAmount/Currency/TaxBasis`) + `uploadVersion` sıfırlama + kategori/link/provenance doğrulaması; tek yetkili `resolveNetPayableForShipmentCost` (`CREDIT_NOTE` `1.200 − 200 = 1.000` mutabakat/özet/bütçe/Value Ledger); `VOIDED`/`CANCELLED` dışlama; `VOIDED` + aktif `REPLACEMENT_INVOICE` mutabakat akışı; rezervasyon yaşam döngüsünde `bookingId` üzerinden tekil kayıt çözümleme + `RECONCILED` `carrierName` kilidi; `validateInvoiceCounterpartyAndBooking` fail-closed (`INVOICE_COUNTERPARTY_REQUIRED`). Yeni migration gerekmedi (`48/48`).
- **Doğrulama:** `build` (`8/8`, `web` `58/58`), `typecheck` (`12/12`), `lint` (`2/2`), `test` (`201/201` API + workspace unit), Excel/PDF export (`EXPORT_OK 7479 1587`), `test-database.cjs integration` (`27/27` paket, `76 passed / 0 fail`; `finance-intelligence` `13/13`, `documents` `12/12`, `finance` `4/4`, `admin-06-founder-analytics` `1/1`), `test-upgrade.cjs` (`exit 0`, **48 migration**), `test-database.cjs browser` (`11/11`), `pnpm test:e2e` (`49/49`), `pnpm audit --prod` (**0 critical, 0 high, 1 moderate**: `uuid@8.3.2` `GHSA-w5hq-g745-h8pq`).

### 2026-12-27T13:38:00+03:00 · Antigravity · PR #77 Final Integrity Fix (P0/P1/P2) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`8f4b81c` üzerine; önceki `8f4b81c` Quality CI: Push `52041200959` ve PR `52041207063` **SUCCESS**; `main`'e birleştirilmedi).
- **Tamamlananlar:** P0 tam düzeltme faturası API/UI yaşam döngüsü (`originalInvoiceId`, `isCreditNote`, `bookingId`, `carrierOrgId`, döngü/tenant/kümülatif limit/paid-floor/no-ledger-cost/`VOIDED` replacement kuralları); P0 birleşik borç/alacak muhasebesi (`computeCorrectedInvoiceBalance`: `1.200 − 200 = 1.000`, `450` ödeme sonrası `550`, void sonrası gerçek geçmiş nakit korunumu); P1 Value Ledger yaşam döngüsü (belge v2/doğrulama düşürme/fatura iptalinde atomik tersleme + `monthlyRoi` canlı yeniden doğrulama + çapraz kaynak çakışma engeli); P1 `exportReport` = `overview` uygunluk eşitliği (`eligibilityStatus`); P2 özel çalışma alanı finansal belge doğrulama UI, Gönderici satır içi fatura bağlama/mutabakat kapatma, tam TR/EN/DE i18n ve `exceljs@4.4.0 > uuid: 11.1.1` (**0 bilinen üretim açığı**).
- **Doğrulama:** `build` (`8/8`, `web` `58/58`), `typecheck` (`12/12`), `lint` (`2/2`, 0 hata), `test` (`3/3 + 201/201`), `EXPORT_AND_CF_OK 6126 7478 1588`, `pnpm audit --prod --audit-level=low` (**0 açık**), `test-database.cjs integration` (`27/27` paket; `documents` `13/13`, `finance-intelligence` `14/14`, `admin-06-founder-analytics` `1/1`), `test-upgrade.cjs` (`exit 0`, **48 migration**), `test-database.cjs browser` (`11/11`, `FIC_SCREENSHOTS=true`), `pnpm test:e2e` (`49/49`). Güncel ekran görüntüleri: `payment-ledger-dark-1440x900.png` ve `document-financial-verify-1440x900.png`.

### 2026-12-27T14:58:00+03:00 · Antigravity · PR #77 Final P0 Muhasebe Denetimi (`9c29417` sonrası) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`9c29417` üzerine; önceki `9c29417` Quality CI: Push `52096008611` ve PR `52096013132` **SUCCESS**; `main`'e birleştirilmedi, force-push yok, yeni migration yok — **48 migration**).
- **Kapatılan Bulgular:**
  1. **Ödemeli fatura yenileme koruması (`apps/api/src/document-reconciliation.ts`):** `REPLACEMENT_INVOICE` artık aktif `CREDIT_NOTE` (`409 ORIGINAL_HAS_ACTIVE_CREDIT_NOTES`) ve `paidAmount > 0` / terslenmemiş `DocumentInvoicePayment` (`409 ORIGINAL_INVOICE_HAS_PAYMENTS`) varlığında fail-closed reddedilir; önce CN iptali + denetlenebilir `PATCH /finance/invoices/:id/payments/:paymentId/reversal` zorunludur (`reversedAt` geçmişi korunur, nakit farkı `0.00`).
  2. **Simetrik düzeltme tahsis bütünlüğü (`apps/api/src/finance-evidence-rules.ts`, `apps/api/src/document-reconciliation.ts`):** `validateCorrectionAllocations` (`createAndReconcileInvoice` + `reconcileExistingInvoice` + `CREDIT_NOTE` + `REPLACEMENT_INVOICE`): simetrik mod eşitliği (`CORRECTION_ALLOCATION_REQUIRED` / `CORRECTION_ALLOCATION_MODE_MISMATCH`), net/vergi/brüt toplam mutabakatı (`CORRECTION_ALLOCATION_TOTAL_MISMATCH`), `tripId`/`freightId` sahipliği (`CORRECTION_TRIP_MISMATCH` / `CORRECTION_FREIGHT_MISMATCH`), sefer bazlı kümülatif `CREDIT_NOTE` net/brüt limiti (`CREDIT_NOTE_TRIP_LIMIT_EXCEEDED`), `CREDIT_NOTE_NO_LEDGER_COST` ve `resolveNetPayableForShipmentCost`/`validateInvoiceCorrectionRelationship` simetrik denetimi.
  3. **Eşzamanlılık hatası (`apps/api/src/operations-store.ts`):** Gerçek paralel CN yarışı (`Promise.all`) `SELECT ... FOR UPDATE` + `Serializable` altında Prisma 6'nın `P2010` (`meta.code === '40001'`) döndürmesi nedeniyle `500` üreten bir açığı yakaladı; `isRetryableSerializationError` ile `P2034` yanında `P2010` (`40001`/`40P01`) yeniden deneniyor → deterministik `[201, 409]`.
- **Doğrulama:** `pnpm build` (`7/7` turbo, `web` `58/58`), `pnpm typecheck` (`12/12`), `pnpm lint` (`2/2`), `pnpm test` (`3/3 + 201/201`), `test-database.cjs integration` (`27/27` paket, `79 pass / 0 fail / 1 skipped`; `documents` `14/14`, `finance-intelligence` `14/14`), `test-upgrade.cjs` (`exit 0`, **48 migration**), `test-database.cjs browser` (`11/11`), `pnpm test:e2e` (`49/49`), `pnpm audit --prod --audit-level=low` (**0 açık**).
- **Kalan Blokajlar:** `LIVE_DATA_PRODUCTION_GATE=false` (üretim/pilot yayını **NO-GO**); yeni commit'in GitHub `Quality` CI sonucu push sonrası doğrulanacaktır.

### 2026-12-27T15:28:00+03:00 · Antigravity · PR #77 Final Cash Refund Accounting Fix (`51379d9` sonrası) · REVIEW_REQUIRED

- **Dal / PR:** `feat/finance-intelligence-center` · PR #77 (`51379d9` üzerine; önceki `51379d9` Quality CI: Push `52104959055` ve PR `52104964319` **SUCCESS**; `main`'e birleştirilmedi, force-push yok).
- **Yeni Migration:** `202612310004_payment_refunds_and_legacy_source` (**49.** migration — `DocumentInvoicePaymentRefund`, `DocumentInvoicePayment.sourceKind`, `INVOICE_PAYMENT_REFUNDED`, `INVOICE_LEGACY_PAYMENT_RESOLVED`).
- **Kapatılan Bulgular:** Gerçek nakit iadesi ≠ hatalı ödeme ters kaydı (`POST/GET /finance/invoices/:id/payments/:paymentId/refunds`, brüt çıkış + ayrı brüt iade girişi `totalRefundsReceived`/`totalRefundsPaid`, `PAYMENT_HAS_REFUNDS`, `PAYMENT_ALREADY_REVERSED`, `REFUND_EXCEEDS_PAYMENT`, `REFUND_CURRENCY_MISMATCH`, kısmi iade yenileme engeli, tam iade yenileme izni, paralel `[201, 409]` yarışı, idempotent tekrar, cross-tenant `404`); tarihsiz eski ödemeler (`POST /finance/invoices/:id/legacy-payments/resolve`, `ORIGINAL_INVOICE_HAS_LEGACY_UNDATED_PAYMENTS`, zorunlu tarih + aktif kanıt, `paidAmount` sıfırlamadan çözümleme, `LEGACY_RESOLVED` ters kaydında `legacyUndatedPaidAmount` geri dönüşü).
- **Doğrulama:** `build` (`7/7`, `web` `58/58`), `typecheck` (`12/12`), `lint` (`2/2`), `test` (`3/3 + 201/201`), `test-database.cjs integration` (`27/27`, `80 pass / 0 fail / 1 skipped`; `documents` `15/15`, `finance-intelligence` `14/14`), `test-upgrade.cjs` (`exit 0`, **49 migration**), `test-database.cjs browser` (`11/11`), `pnpm test:e2e` (`49/49`), `pnpm audit --prod --audit-level=low` (**0 açık**).

## 2026-12-27T20:14:07+03:00 · [SEC-09.5](docs/security/SEC095.md)

D:/fos-sec00 codex/sec-09-5 from 5ab3bfce10bcc476a81f4e2697d42f732eb72631. Combined main 6ae3079 with PR #84. Preserved financial and admin features. Caddy and owner prerequisites remain open. Preserve NO-GO, .sec00 and other worktrees. See stacked PR for final evidence.

PR #85 follow-up. Both local backend specs passed clean-rescan assertions on isolated PostGIS. The cached web build timed out later on tracking and finance UI requests. Use the clean CI build for end-to-end results. Full Semgrep still reports 12 matches. Release remains NO-GO.

### 2026-12-27T16:00:00+03:00 · Antigravity · MOBILE ACCEPTANCE FINAL CLOSURE · AVAILABLE

- **Dal / Taban:** `freightos_mobile_responsiveness_audit` (taban `2826ee7`, `main`'e birleştirme veya push yapılmadı).
- **Yapılanlar:** `viewport-fit=cover` ve Safe Area, `66 px` tablet rayı, opak kaydırılabilir kenar çubuğu (`1024×768` / yatay), `320 px` erişilebilir `TR/EN/DE` dil seçici rozeti, `16 px` mobil girdiler (`32 → 0` rota), `/app/documents` CMR/Uyuşmazlıklar taşma düzeltmesi (`0 px`), `/app/jobs` kart etiketleri, `.ops-hub` `44 px` kontrolleri, `command-palette.tsx` TR/EN/DE boş durum + `toLocaleLowerCase(locale)`, `/pricing` `NaN` koruması, sürücü portalı form/dosya koruması ve `DataPortabilityService` single-flight + atomik `updateMany` + stale `PROCESSING` kurtarma düzeltmesi. Kalıcı `tests/e2e/mobile-acceptance.spec.ts`, `scripts/mobile-cross-browser.mjs` ve `docs/audits/mobile-acceptance-control-matrix.json` eklendi.
- **Doğrulama:** `build`/`typecheck` (`12/12`)/`lint` **PASS**; birim **187/187** + `format-tr` **1/1**; temiz `freightos_test:5434` (PostGIS 17.5/3.5.2, 34 migration) entegrasyon **19/19** (`pr05` **3/3**, `integration` **8/8**); arka uç E2E **10/10** (`consolidation` izole tekrarında `20.0s` PASS); ön yüz E2E **47/47** (`design-lock` `0%–0.37%`); `audit-12vp` **278/278**; çapraz tarayıcı Chromium/WebKit/Firefox **105/106 PASS** (tek uyarı WebKit iPad Portrait iptal edilen `?_rsc=` prefetch).
- **Kalan engeller:** Fiziksel iOS/Android cihaz testi (**BLOCKED**); üretim sağlayıcı kapıları kapalı (`LIVE_DATA_PRODUCTION_GATE=false`, **NO-GO**). Ayrıntılar: [MOBILE-ACCEPTANCE-20261227.md](docs/audits/MOBILE-ACCEPTANCE-20261227.md).

### 2026-12-27T16:12:00+03:00 · Antigravity · MOBILE-QA-CLOSE · AVAILABLE

- **Dal / Taban:** `freightos_mobile_responsiveness_audit` (taban `2826ee7`, önceki `1b93eac`, PR incelemesine hazır; push/merge yok).
- **Ek kapanış düzeltmesi:** `DataPortabilityService.executeExportJob` içinde monoton `attempts` fencing-token (`attempts: current.attempts → expectedAttempt`), sürümlü `${job.id}-a${expectedAttempt}.zip` depolama anahtarı, `READY`/`FAILED` yazımlarında fencing şartı ve fenced-out/hatalı arşivlerin `storage.delete` temizliği; çoklu instance eşzamanlılık testi (`pr05.integration.test.ts` **3/3**) ve son kenar çubuğu öğesine kaydırma erişimi testi (`mobile-acceptance.spec.ts` **6/6**).
- **Temiz son doğrulama:** `api` `build`/`typecheck`/`lint` **PASS**; `pnpm test` **187/187** (+ `format-tr` **1/1**); temiz `freightos_test:5434` (PostGIS 17.5/3.5.2) entegrasyon **19/19**; sıralı backend E2E **10/10** (`1.1 dk`, `consolidation` `9.3s`); `mobile-acceptance.spec.ts` **6/6** (önceki `pnpm test:e2e` **41/41** ile toplam **47/47**).
- **Kararlar:** Yerel masaüstü **PASS**, emüle mobil/tablet **PASS**, fiziksel cihaz **BLOCKED**, üretim yayını **NO-GO**.

### 2026-12-27T16:17:00+03:00 · Antigravity · MOBILE-QA FINAL VERIFICATION · CLOSED

- **Dal / Taban:** `freightos_mobile_responsiveness_audit` (taban `2826ee7`, önceki `20d834f`; push/merge yok).
- **Ek güvenlik düzeltmesi:** `DataPortabilityService.executeExportJob` `catch` bloğunda belirsiz commit (`COMMIT` ack düşmesi / DB erişilemez) durumunda `READY` arşivinin silinmesini önleyen DB doğrulaması eklendi (`apps/api/src/data-portability.ts`). `apps/api/test/pr05.integration.test.ts` içine geç stale worker `-a1.zip` temizliği ve ack hatasında `READY` arşiv korunumu regresyon testi eklendi.
- **Doğrulama:** `api` `build`/`typecheck`/`lint` **PASS**; `pr05.integration.test.js` **4/4 PASS**; tek birleşik `pnpm test:e2e` **`47/47` PASS (`3.0m`)** (`design-lock` piksel farkı `0%–0.55%`, `tiles` `0%–0.37%`, `mobile-acceptance.spec.ts` `6/6`); WebKit `iPad (gen 7)` hedef doğrulamasında `87` `?_rsc=` isteği HTTP `200`, `pageerror: 0`, `requestfailed: 0`.
- **425 kontrol mutabakatı:** `12` rotada `425` DOM keşfi (`3` başlangıçta devre dışı); `47/47` E2E + `10/10` arka uç E2E + çapraz tarayıcı akış testleri ile işlevsel kapsama; kalan `35/47` rota ortak bileşen ve `309`/`278` düzen matrisiyle doğrulandı. Kalıcı QA scriptleri ve `mobile-acceptance-control-matrix.json` makineye özgü yol veya gizli bilgi içermez.
- **Kapanış kararları:** Yerel masaüstü **PASS**, emüle mobil/tablet **PASS**, fiziksel cihaz **BLOCKED**, üretim yayını **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

### 2026-12-27T16:52:00+03:00 · Antigravity · VIRTUAL DEVICE ACCEPTANCE · CLOSED

- **Dal / Taban:** `freightos_mobile_responsiveness_audit` (taban `1b64092`, push/merge yok).
- **Altyapı:** Windows 10 `10.0.19045` + `WHPX` (`accel: 0`), `D:\Android\Sdk` (`android` CLI `1.1.17205650`, `emulator` `37.3.10`, `platform-tools` `37.0.3`, `android-35/36/36.1` Google Play x86_64). Yerel API (`127.0.0.1:3001`, `freightos_test:5434`) ve Web (`127.0.0.1:3000`) `adb reverse tcp:3000 tcp:3000` üzerinden güvenli şekilde bağlandı.
- **Sonuç:** **4 / 4 gerçek Android AVD PASS** (`small_phone` Android 16 / Chrome 134, `medium_phone` Android 16 / Chrome 133, `flagship_phone` Android 15 / Chrome 124, `medium_tablet` Pixel Tablet Android 15 / Chrome 124): `48/48` rota `0 px` taşma / `0` konsol-sayfa-HTTP hatası, Gboard sanal klavye, dokunmatik kaydırma, gerçek `wm user-rotation lock` döndürme (`medium_phone` `915×308 ↔ 412×811`, `medium_tablet` `800×1116 ↔ 1280×636`), `TR/EN/DE` yerel seçici, `history.back()`, CMR/ePOD, gerçek `login 200 → reload → me 200` oturum kalıcılığı, `/driver/[token]`, `Slow 3G`/çevrimdışı kurtarma ve `font_scale 1.3` **PASS**.
- **Düzeltme:** `/pricing` sayısal girdisinin `360/412 px`'te `< 16 px` olması `apps/web/src/app/pricing/pricing.css` içinde yalnızca `@media (max-width: 768px)` altında `16px` yapılarak giderildi (`web` `build`/`typecheck`/`lint` **PASS**, `mobile-acceptance.spec.ts` **6/6 PASS**).
- **Ayrı kararlar:** Masaüstü tarayıcı emülasyonu **PASS**, OS düzeyinde Android sanal cihaz **PASS**, Apple iOS/iPadOS Simulator **BLOCKED** (Windows ana makine / macOS yok), fiziksel cihaz **BLOCKED**, üretim yayını **NO-GO**. Ayrıntılar: [VIRTUAL-DEVICE-ACCEPTANCE-20261227.md](docs/audits/VIRTUAL-DEVICE-ACCEPTANCE-20261227.md).

### 2026-12-27T20:15:00+03:00 · Antigravity · FINAL MOBILE QA REMEDIATION · CLOSED

- **Dal / Taban:** `freightos_mobile_responsiveness_audit` (taban `e87e6d2`, push/merge yok).
- **Kapatılan denetim açıkları:** `55/55` tam rota envanteri ve taraması (`exhaustive-functional-qa.mjs`: `1419` keşfedilen kontrol, `1410` etkin, `9` devre dışı, `34/35` işlevsel doğrulama PASS, `0` FAIL); `small_phone` RAM mutabakatı (`1536 MB` ayar + `-memory 1536` → Emulator `37.3.10` `API 36.1` alt sınırı `2560 MB` → `MemTotal: 2527520 kB ≈ 2468 MB`, `nproc: 2`); Play Store hesapsız (`Accounts: 0`) güncelleme yerine resmi `android-37.2` ile **`api37_latest` (Android 17 / Chrome `149.0.7827.5`) `55/55` rota PASS** (`Chrome PSS: 138 MB`, `rotated: true`, `cmrAriaSelected: "true"`).
- **Kod düzeltmeleri:** `driver-client.tsx` + `driver-portal.css` (ayrılmış `Dosya / galeri seç` ve `Kamerayla çek` düğmeleri + `.dp-field input.dp-hidden-file` ile `+32 px → 0 px` taşma düzeltmesi, `320/390/430 px` canlı linkte doğrulandı, `VIEWER` RBAC `403`); `documents-workspace.tsx` + `private-workspace.css` (WAI-ARIA `tablist`/`tab`/`aria-selected`/`tabpanel` + `ArrowLeft/ArrowRight/Home/End` klavye gezintisi).
- **Doğrulama:** `web build` (`56/56`), `typecheck`, `lint` **PASS**; **`23/23` hedefli E2E PASS (`1.7m`)** (`design-lock` `%0–%0.55`, `documents`, `mobile-acceptance` **`7/7`**, `pilot-readiness`, `signature-design`).
- **Kalan engeller:** Apple/iOS Simulator (**BLOCKED**), fiziksel iOS/Android (**BLOCKED**), Google hesapsız Play Store güncellemesi (**BLOCKED**), üretim kapısı (`LIVE_DATA_PRODUCTION_GATE=false`, **NO-GO**).

### PR #86 integration follow-up

At `530b875beeab19a7667cbd2295d0b494e839ec55`, Quality passed 49 web and 13 backend E2E tests. Security verified 56 migrations, document restore and append-only grants. Independent review accepted the finance quarantine correction.

Integrated main `7c57ef487021e63cd926703eb478bf8fc82be9f0` with mobile layout, accessible tabs and separate camera/file inputs. Preserved authenticated driver requests and unchanged SEC workflows. Export retries use per-attempt archives and atomic claims with requester rechecks, sanitized errors, scoped audit and private document checks. Download accepts legacy or winning keys only. API compilation, web typecheck and isolated PR05 integration passed, including stale and foreign key rejection. PR #85 holds final candidate evidence. NO-GO remains in force.

### MAIN-CONSOLIDATION-FINAL · REVIEW_REQUIRED
Base 7f7ca292. RE stack through #65 once, #68, #67, current-shell TR/EN and presets from #88, standalone #41. #87 legacy shell and obsolete #88 baseline tooling excluded. Velocost 9bdd1cb preserved locally. Targeted routing, provider, preset and offline Kratos tests passed (two Kratos database cases deferred to CI). Protected Quality, Security and independent approval required. Production NO-GO.

### 2026-12-28T03:05:47+03:00 · PR #89 · REVIEW_REQUIRED
3076757 and 05770c5 address four review findings. Ten targeted tests passed. HAR and JSON evidence reviewed. SEC-03 inventory includes the guarded assistant status endpoint. Require Quality, Security, Kratos and independent approval. Production NO-GO.

### 2026-12-28T03:20:38+03:00 · PR #89 ADMIN-05 · REVIEW_REQUIRED
Base 0fcc919c. Unique feasible partial geometry is checked independently of recommendation. F01–F33 passed on migrated freightos_test before push. CI and independent approval required. Production NO-GO.

### 2026-12-30T05:36:00+03:00 · Antigravity · DEMO-REBUILD-01 + MAP-UNIFICATION-01 · REVIEW_REQUIRED

- **Dal / Taban:** `demo-rebuild-01` (PR #92 doğrulanmış HEAD `b1b0886ab8d6ef535f38c49e1f9e18999f2ff321` üzerinde; izole worktree `D:/FreightOS-Worktrees/demo-rebuild-01`, izole web portu `3200`).
- **Tamamlananlar:** Kalıcı `REAL_MAP_STANDARD.md` ve `scripts/check-real-map-policy.mjs` (`lint` + CI); Türkiye geneli PMTiles (`turkey-omt-a1a01197`, `751,98 MiB`, `387.171` tile, HTTP `206`); Valhalla 3.9.3 loopback `18077` ayağa kaldırıldı (`turkey-probe-a1a01197`); `/api/map-geocoding` (`1.094` yer, `81/81` il); sahte haritalar ve AI görseller kaldırıldı; `admin/maplibre-atlas.tsx`, `corridor-network.tsx`, `DuzceSakaryaDemo.tsx` ortak `FreightOSMap` üzerinde birleştirildi; Industrial Intelligence ana sayfa, 21st.dev `Header 3` (`8971`) + `TransitionPanel` (`1649`) ve gizlilik onaylı Unsplash medyası (`MEDIA_MANIFEST.md`, `21ST_COMPONENT_MANIFEST.md`) entegre edildi.
- **Doğrulama:** `check:real-map` PASS, `build` PASS, `typecheck` PASS, `lint` PASS (0 hata), `test` `259/259` PASS, Valhalla Python `16/16` OK, Playwright QA `16` sayfa/boyut (`168` PMTiles `206`, `13` Valhalla `200`, `0` konsol/sayfa/taşma hatası), `81/81` il arama PASS.
- **Açık Engeller:** Ticari sağlayıcılar (`BLOCKED_EXTERNAL_PROVIDER`), BG/AB sınır ötesi Valhalla grafiği, Pexels video indirmeleri (`BLOCKED_EXTERNAL_MEDIA_DOWNLOAD`), fiziksel iPad / uzak Tailscale donanım testi ve üretim kapısı (`LIVE_DATA_PRODUCTION_GATE=false`, **NO-GO**).
- **PR Hedefi:** PR #92 açık olduğu için stacked PR hedefi `fix/registration-password-ux` dalıdır; bağımsız inceleme ve yeşil CI olmadan birleştirilmez.

### 2026-12-30T10:03:00+03:00 · Antigravity · DEMO-REBUILD-FIX-01 · IN_PROGRESS (CI & TR+BG bekleniyor)

- **Dal / Taban:** `demo-rebuild-01` (PR #94, stacked on open PR #92 `b1b0886ab8d6ef535f38c49e1f9e18999f2ff321`; izole worktree `D:/FreightOS-Worktrees/demo-rebuild-01`, izole web portu `3200`).
- **Kapatılan denetim bulguları:**
  - CI Quality koşusu `52664415514` içindeki 5 başarısız E2E spec'in tamamı (`admin.spec.ts`, `localization-tr-en.spec.ts`, `sprint-02.spec.ts`, `sprint-045.spec.ts`, `workspace.spec.ts`) düzeltildi; hero `<Link href="/login">`, `#product` bağlantısı, erişilebilir mobil çekmece seçicileri, WebGL hata kalkanı ve tam TR/EN/DE yerelleştirme geri yüklendi.
  - `1.094` yerleşimlik JSON yerine **471.913 kayıtlık self-hosted TR+BG OSM SQLite FTS5 + 0.05° uzamsal ızgara** geokodlama dizini (`geocoding.sqlite`, `155,7 MiB`, `infrastructure/geocoding/build_geocoding_index.py`) eklendi; `apps/web/src/app/api/_lib/map-paths.ts` ile sabit Windows yolları kaldırıldı. `10/10` geokodlama sözleşme testi PASS (`scripts/test-geocoding-contracts.mjs`).
  - `DuzceSakaryaDemo.tsx`: `kind`/`precision`/`ambiguous` etiketleri, seçim sonrası açılır listenin yeniden açılma hatasının düzeltmesi (`suppressSearchRef`) ve `Escape` kapatma desteği.
  - `scripts/check-real-map-policy.mjs` güçlendirildi (taşınabilirlik, WebGL/tile hata kalkanları, rota kökeni ve FTS5 geokodlama sözleşmeleri).
  - Wikimedia Commons **CC BY 2.0** gerçek kuşbakışı otoyol videosu (`highway-aerial.{webm,mp4}` + `highway-aerial-poster.webp`, `prefers-reduced-motion` uyumlu, atıf altbilgide ve `MEDIA_MANIFEST.md`'de) hero arka planına eklendi.
- **Doğrulama:** `pnpm check:real-map` **PASS (0 ihlal)**, `pnpm build` **PASS**, `pnpm typecheck` **12/12**, `pnpm lint` **0 hata** (3 `no-img-element` uyarısı), `pnpm test` **259/259**, Python Valhalla **16/16**, canlı haritalı hedefli E2E **24/24**, tam CI yansıması `pnpm test:e2e` **`68 passed, 0 failed, 1 skipped`**, `verify-81-provinces-tiles.mjs` (**`81/81` il, `12/12` ilçe `z=13` PMTiles, `10/10` Valhalla rota matrisi, tile/routing hata kurtarma**), `verify-demo-workflows.mjs` (**`18/18` PASS**, `/app/routes` canlı hesaplama + rol izolasyonu + sıfırlama), `verify-cross-browser-cwv.mjs` (**`21/21` Chromium/Firefox/WebKit**, ana sayfa masaüstü `LCP 484 ms / CLS 0.0389`, mobil `LCP 336 ms / CLS 0.0001`).
- **Süren / açık kalemler:** TR+BG sınır ötesi Valhalla grafiği (`tr-bg-a1a01197-b21b0cb7`) arka planda derleniyor (`active.json` henüz `turkey-probe-a1a01197`'de). Ticari sağlayıcı anahtarları, fiziksel iPad testi ve mevcut `3000` kuralına dokunmadan Tailscale `3200` erişimi açık. Üretim kapısı **NO-GO**.

### 2026-12-30T15:29:00+03:00 · Antigravity · DEMO-REBUILD-FIX-02 · REVIEW_REQUIRED

- **Dal / Taban:** `demo-rebuild-01` (PR #94, stacked on open PR #92 `b1b0886ab8d6ef535f38c49e1f9e18999f2ff321`; önceki yeşil HEAD `b401e89`).
- **Tamamlananlar:**
  - TR+BG PMTiles (`tr-bg-omt-809e1980`, `967,40 MiB`, `581.197` tile, `sha256: f01ccd1eb14d...`) derlendi ve etkinleştirildi; `map-routing/demo` aktif PMTiles ∩ Valhalla `coverageBbox` kesişimini zorluyor (`422 BASEMAP_COVERAGE_MISMATCH`); `İstanbul → Sofia` ve `Sofia → Plovdiv` gerçek Bulgaristan vektör altlığı üzerinde görsel olarak doğrulandı.
  - CLS düzeltildi: `home-desktop 0.0041`, `home-mobile 0.0018`, `map-demo-desktop 0.0837`, `app-overview-desktop 0.0016` (hepsi `≤ 0.1`).
  - `verify-demo-workflows.mjs` `8/8` durum değiştiren senaryo (araç ekleme + reload kalıcılığı, CPIE senaryoları, finans sekmeleri, belge klavye gezintisi, `/app/routes` `R1` hesaplama, `shipper` izolasyonu, sıfırlama).
  - `verify-cross-browser-cwv.mjs` `21/21` katı Chromium/Firefox/WebKit (`errorAlerts === 0`, `route429 === 0`, `pmtiles206 >= 1`, `route200 >= 1`); `corridor-network.tsx` istek tekilleştirme.
  - `map-geocoding`: öncelik sıralı `LIMIT 400` kaldırıldı, SQLite uzamsal en-yakın sıralama + hassasiyet eşikleri + `UNSUPPORTED_COUNTRY` (`12/12` PASS).
  - `verify-81-provinces-tiles.mjs`: gerçek MVT v2 protobuf decode + Chromium `z=13` `gl.readPixels` (`81/81` il, `12/12` ilçe, `3/3` BG şehri, `7/7` TR+BG rota matrisi, `314` HTTP `206`).
  - İzole Tailscale HTTPS: `https://desktop-n7hg9id.taila343e5.ts.net:8443 -> 127.0.0.1:3200` (`443 -> 3000` dokunulmadı).
- **Doğrulama:** `check:real-map` PASS (`0` ihlal), `typecheck` `12/12`, `lint` `0` hata, `test` `259/259`, `verify-demo-workflows` `8/8`, `verify-cross-browser-cwv` `21/21` (`CLS ≤ 0.1`), `verify-81-provinces-tiles` `81/81`, `test-geocoding-contracts` `12/12`.
- **Açık Engeller:** Ticari sağlayıcılar, fiziksel iOS testi (çalıştırılmadı), geniş AB depolama kısıtları, BG Latin-alias yerleşim dizinlemesi. Üretim kapısı **NO-GO**.

### 2026-12-30T16:14:00+03:00 · Antigravity · FINAL MAP CLOSURE · REVIEW_REQUIRED

- **Dal / Taban:** `demo-rebuild-01` (PR #94, önceki yeşil HEAD `9d3ff45`, stacked on PR #92 `b1b0886`).
- **Kapatılan son 4 bulgu:**
  - `POST /api/map-routing/demo`: eksik/geçersiz/kesişmeyen PMTiles veya Valhalla `coverageBbox` meta verisinde fail-closed (`503 COVERAGE_METADATA_UNAVAILABLE`); tek bacak, çok duraklı, birleştirilmiş ve önbelleklenmiş tüm rota geometrilerinin **her noktası** aktif kesişim bbox'ına göre doğrulanır (`422 ROUTE_GEOMETRY_OUTSIDE_COVERAGE`).
  - `FreightOSMap.tsx`: yeniden denemede `/api/map-tiles/health` tekrar sorgulanır, hata eşleştirme genişletildi (`404`/`429`/`5xx`/`Unexpected status`) ve `tileError` durumunda tüm rota katmanları/işaretçiler aktif olarak gizlenir (`visibility: 'none'`, `data-route-overlays-hidden="true"`). `tests/e2e/map-demo.spec.ts` kurtarma testi eklendi.
  - `/api/map-geocoding`: çift yönlü Bulgarca Latin ↔ Kiril `BG_CITY_ALIASES` araması eklendi (`Sofia ↔ София`, `Plovdiv ↔ Пловдив`, `Svilengrad ↔ Свиленград` vb.).
  - `docs/REAL_MAP_STANDARD.md`: bağımsız 81 il MapLibre+PMTiles render düzeneği (`verify-81-provinces-tiles.mjs`) ile paylaşılan `FreightOSMap` ürün arayüzü kabulü (`/`, `/map-demo`, `/app/overview`, `/app/fleet`, `/app/routes`, `/admin`) açıkça ayrıştırıldı.
- **Üretim kapısı:** **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

### 2026-12-30T17:10:00+03:00 · Antigravity · ROUTING-UNIFICATION-01 · REVIEW_REQUIRED

- **Dal / Taban:** `demo-rebuild-01` (PR #94, önceki yeşil HEAD `1ab15d9`, stacked on PR #92 `b1b0886`).
- **Kök Neden Düzeltildi:**
  - `freightos-valhalla-valhalla-gateway-1` güncel `infrastructure/valhalla/gateway.py` ile yeniden derlenip `127.0.0.1:18077`'de sağlıklı başlatıldı (`/health` artık `datasetVersion` + `artifactSha256` + `coverageBbox` döndürüyor).
  - `apps/web/src/features/demo-workspace/routing.ts` üzerinden `FixtureRoutingAdapter`, `FixtureTrafficProvider`, `FixtureWeatherAdapter` tamamen kaldırıldı; `scripts/check-real-map-policy.mjs` içine `no-fixture-routing-runtime` kalıcı yasağı eklendi.
  - Yeni `apps/web/src/app/api/routing/demo/route.ts`, `TruckRoutingEngine` + `CustomRoutingAdapter` + `apps/web/src/app/api/_lib/osm-geocoding-resolve.ts` (`471.913` kayıtlık TR+BG FTS5 SQLite dizini, 27 Bulgar il merkezi için üçlü `Latin ↔ Kiril ↔ OSM name:tr` takma adları) ile kriptografik `trustAnchorVerified: true` doğrulamasıyla çalışır. `Bursa → Munich → Lyon` gibi kapsam dışı ülkeler fail-closed `422 OUTSIDE_COVERAGE` döner.
  - `route-map.tsx` sahte sentetik etiketi, `routing-workspace.tsx` başlığı (`Demo · Real Map & Routing`), hazır rota ön ayarları (`R1–R6` TR+BG), dönüş varsayılanları (`Bursa → İstanbul`), süre yuvarlama ve `TR`/`BG`/`TR → BG` ülke rozetleri düzeltildi.
- **Doğrulama:** `check:real-map` (`0` ihlal), `web build` PASS, `typecheck` `12/12`, `lint` `0` hata, `test-map-security.mjs` `5/5`, `test-geocoding-contracts.mjs` `12/12`, canlı Valhalla Playwright (`routing.spec.ts`, `map-demo.spec.ts`, `sprint-045.spec.ts`) `10/10` PASS, 6 canlı `/app/routes` koridoru + `CPIE` aktarımı (`197 km`) + izole Tailscale HTTPS `:8443` (`LIVE_PROVIDER`, `8` PMTiles `206`).
- **Açık Engeller:** Ticari sağlayıcılar (`HERE_API_KEY`, `PTV_API_KEY`, Open-Meteo), fiziksel iOS/iPad testi (çalıştırılmadı), 17 ülkeli AB depolama/RAM sınırı (`HARDWARE_STORAGE_CONSTRAINED`: ~`70–90+ GiB` SSD / `16–32 GiB` RAM gerekli; mevcut makine `15,2 GB` RAM / `3,83 GiB` Docker WSL2 / `50 GiB` boş `D:`). Üretim kapısı **NO-GO**.

### 2026-12-30T17:40:00+03:00 · Antigravity · ROUTING-UNIFICATION-FIX-01 · REVIEW_REQUIRED

- **Dal / Taban:** `demo-rebuild-01` (PR #94, önceki yeşil HEAD `e5ae701`, stacked on PR #92 `b1b0886`).
- **Kapatılan denetim bulguları:**
  - `routing-demo-policy.ts`: `55/45` sınır ötesi bölme ve zorlanmış `0` `unknownTollKm` kaldırıldı (`TR→BG` ve `BG→BG` eksik admin/toll verisi tam `unknownTollKm` + açık uyarı ile korunur; çok ülkeli gateway verisi varsa olduğu gibi korunur ve `±0,05 km` mutabakatı denetlenir).
  - `CHEAPEST`/`NO_TOLL` → `AVOID_TOLLS`; etiketlerde `(CHEAPEST,` kaldırıldı.
  - Global `'demo-isolated-session'` → `HttpOnly; SameSite=Lax` CSPRNG `freightos_demo_route_sid` (`250`/gün oturum + `5.000`/gün global tavan) ve sunucu kontrollü `new Date().toISOString()` saati (istemci `nowIso` yok sayılır).
  - `DatasetScopedRouteCache`: `datasetId`/`artifactSha256`/`coverageBbox` değişiminde önbellek anında temizlenir.
  - `packages/routing/src/engine.ts` (`compareReturnLoads`): eksik `provenanceEvidence` ve `dataSourceKind` aktarımı düzeltildi.
  - `route-map.tsx`, `overview.tsx`, `trip-gps.tsx` ve `/api/routing/demo` (`calculate` + `return-compare`): katı `LIVE_PROVIDER` + `verified && trustAnchorVerified` + geçerli sonlu geometri ve bbox doğrulaması zorunlu.
  - `tests/e2e/routing.spec.ts`: offline fail-closed testi ile canlı TR+BG Valhalla kabul testi ayrı `test.describe` bloklarına ayrıldı.
  - `scripts/test-routing-demo-policy.mjs`: `6/6` hedefli regresyon testi eklendi.
- **Üretim kapısı:** **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).

### 2026-12-30T18:10:00+03:00 · Antigravity · TR-ONLY-01 · REVIEW_REQUIRED

- **Bağlayıcı Kurucu Kararı:** FreightOS aksi açıkça değiştirilene kadar **yalnızca Türkiye (`TR`)** kapsamındadır. Avrupa genişlemesi, geniş AB donanım yükseltmeleri ve yabancı sağlayıcı gereksinimleri aktif engel olmaktan çıkarıldı.
- **Dal / Taban:** `demo-rebuild-01` (PR #94, önceki yeşil HEAD `aadd5fa`, stacked on PR #92 `b1b0886`).
- **Aktif Türkiye Veri Setleri (Sıfır İndirme / Sıfır Yeniden Derleme):**
  - PMTiles: `turkey-omt-a1a01197` (`751,98 MiB`, `387.171` tile, `bbox [25.5, 35.8, 44.9, 42.2]`). Arşiv: `tr-bg-omt-809e1980` (`previous.json`).
  - Valhalla 3.9.3: `turkey-probe-a1a01197` (`1.816` tile, kanonik SHA-256 `artifactSha256` ve `datasetVersion` ile mühürlendi). Arşiv: `tr-bg-a1a01197-b21b0cb7` (`previous.json`).
- **Yapılan Kapanış Değişiklikleri:**
  - `turkey-coverage.ts` poligon kontrolü ile dikdörtgen bbox köşelerindeki komşu ülke alanları reddedilir; `/api/map-geocoding`, `osm-geocoding-resolve.ts`, `/api/map-routing/demo`, `/api/routing/demo` ve `R1–R6` ön ayarları salt `TR` olarak kısıtlandı.
  - `gateway.py` ve `routing-demo-policy.ts`: uydurma `0,01 km` ve `toll_km` çift sayımı kaldırıldı (`tollRoadKm + freeRoadKm + unknownTollKm == distanceKm`).
  - `admitAtomicQuota` / `reconcileAtomicQuota`: sağlayıcı çağrısı öncesi atomik oturum (`250`/gün) + global (`5.000`/gün) kota rezervasyonu.
  - `hasVerifiedCalculateProvenance` + `validateCalculateResponseCoverage` + `validateReturnCompareCoverage`: önbellek ve `return-compare` dâhil tüm alternatif/bacaklarda provenance ve pozitif mesafeli geometrisiz bacak reddi.
- **Üretim kapısı:** **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).


### 2026-12-31T01:52:00+03:00 · Antigravity · FINAL-ACCEPTANCE-01 (2/3) · REVIEW_REQUIRED

- **Dal / Taban:** `demo-rebuild-01` (PR #94, önceki yeşil HEAD `5ed7c7c`, stacked on PR #92 `b1b0886`). Kapsam: **yalnızca Türkiye (`TR-ONLY-01`)**.
- **Kapatılan son bağımsız denetim bulguları:**
  - **Kota eşzamanlılığı (`routing-demo-policy.ts`, `route.ts`):** Eski `seedUsage` / `globalBefore` üzerine yazma deseni kaldırıldı. `AtomicDemoQuotaCoordinator` (`AsyncLocalStorage` + `globalInFlight`/`sessionInFlight` + senkron delta `+=`/`-=`) eklendi; `calculate` `1`, `return-compare` `6` birim ön rezervasyonla çalışır, başarısız/retry çağrılarda harcanan gerçek birim korunur.
  - **Otoriter OSM Türkiye sınırı (`turkey-coverage.ts`, `turkey-osm-boundary.json`):** Elle çizilmiş poligon yerine `turkey-latest.osm.pbf` (`MD5 a1a0119710114b7ca5b20ec9da4b2c0d`) içindeki OSM `relation/174737` (`ISO3166-1=TR`, `admin_level=2`, `4.570` nokta / `72.929` ham, `eps=0.001°`, `87,7 KiB`, `ODbL-1.0`) kullanıldı. Gökçeada, Bozcaada, Marmara Adası, sınır kapıları ve feribot iskeleleri `true`; Plovdiv, Svilengrad, Alexandroupoli, Batumi, Aleppo, Mosul, Yerevan, Rhodes, Lesvos, Kastellorizo `false`.
  - **Toll sınıfı vs. tarife tamlığı (`gateway.py`, `routing-demo-policy.ts`):** Gerçek OSM `edge.toll` `tollRoadKm`/`freeRoadKm`/`unknownTollKm` verisi korunur; tarife `PARTIAL`/`UNAVAILABLE` iken `completeTotalAmount: null` kalır. Canlı kanıt: `İstanbul→Ankara` `304.55 / 218.22 / 0 km` (`known=2368.00 TRY`, `complete=null`); `Çanakkale→Gelibolu` `10.77 / 41.68 / 0.01 km` (`known=2925.00 TRY`, `complete=null`).
  - **Dokümantasyon & UI kapsam uyumu:** `DuzceSakaryaDemo.tsx`, `corridor-network.tsx` (`Adana → Trabzon`), `site-header.tsx`, `README.md`, `AGENTS.md`, `docs/REAL_MAP_STANDARD.md` yalnızca Türkiye kapsamına hizalandı.
- **Doğrulama:** `check:real-map` (`0`), `web build` PASS, `typecheck` `12/12`, `lint` `0` hata, `test-routing-demo-policy.mjs` `5/5`, `test-map-security.mjs` `5/5`, `test-geocoding-contracts.mjs` `11/11`, 9 canlı TR koridoru + `solo 18t` + `422 OUTSIDE_COVERAGE` + Tailscale HTTPS `:8443` `return-compare` (`200 LIVE_PROVIDER`, `allLegsVerified: true`), `verify-demo-workflows.mjs` `8/8`, `verify-cross-browser-cwv.mjs` `21/21` (`CLS ≤ 0.0351`), Playwright `map-demo.spec.ts` + `routing.spec.ts` `7/7`.
- **Açık sınırlılıklar / birleştirme öncesi koşullar:** PR #92 (`b1b0886`) bağımlılığı, bağımsız insan incelemesi, fiziksel iOS/iPad testi (çalıştırılmadı), ticari canlı sağlayıcılar (`HERE_API_KEY`, `PTV_API_KEY`, Open-Meteo ticari onayı). Üretim kapısı: **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`).


### 2026-12-31T02:20:00+03:00 · Antigravity · MAIN-MERGE-01 (3/3) · REVIEW_REQUIRED

- **Dal / Taban:** `demo-rebuild-01` (PR #94, önceki yeşil HEAD `a713176`, taban PR #92 `b1b0886`). Kapsam: **yalnızca Türkiye (`TR-ONLY-01`)**.
- **Kapatılan 4 Codex inceleme bulgusu:**
  1. `PRRT_kwDOWL52rc7KqVpu` (`providerId`): `/api/routing/demo` `geocode` yanıtı `providerUsed` yerine `providerId: 'CUSTOM'` döndürür ve `geocodeResponseSchema.parse(...)` ile doğrulanır.
  2. `PRRT_kwDOWL52rc7KqVpx` (Varsayılan port `8077`): `resolveLoopbackGatewayCandidates()` / `findHealthyLoopbackGateway()` varsayılan olarak `8077` → `18077` problar (explicit env fallback yapmaz, non-loopback reddeder).
  3. `PRRT_kwDOWL52rc7KqVp1` (Deneme öncesi atomik kota): `ProviderExecutor.executeWithResilience()` içine `beforeAttempt` eklendi; `TruckRoutingEngine` tüm geocode/route/return-compare denemelerinde ve `WEATHER_BATCH` öncesinde kotayı atomik olarak uygular (`budget=1, maxRetries=2` → tam `1` çağrı, `1` birim kullanım).
  4. `PRRT_kwDOWL52rc7KqVp6` (Paylaşılan çekirdek): `apps/web/src/app/api/_lib/demo-routing-core.ts` oluşturuldu; `/api/map-routing/demo` doğrudan `/truck-routes` / `callValhallaLeg()` çağrılarından arındırılarak `TruckRoutingEngine`, `CustomRoutingAdapter`, `AtomicDemoQuotaCoordinator` ve provenance doğrulama çekirdeğine bağlandı.
- **Onay politikası güncellemesi (2026-12-31):** Kurucu yetkisiyle zorunlu insan onayı kalıcı olarak kaldırıldı (`required_approving_review_count: 0`). Kalan tüm dal korumaları (`pull_request`, `non_fast_forward`, `deletion`, zorunlu `quality`/`security` CI) ve Türkiye-only kapsamı korunur. PR #92 `main` dalına birleştirildi (`96ac7ba`); PR #94 `main` ile güncellenip retarget edildi. Üretim kapısı: **NO-GO**.

## 2026-12-28T18:22:10+03:00 · Skydive · REVIEW_REQUIRED

Base 8e5e817. Inventory a3a0b43, pilot ed8cf5b, setup failure handling 44fc6e8. [Tests and blockers](docs/FINAL_COMPLETION_REPORT.md). Local launcher started from this worktree on ed8cf5b. Preserve isolated pilot and generated Next types. Production NO-GO.

## 2026-12-28T18:39:50+03:00 · Skydive QA · REVIEW_REQUIRED

PR #91 initial CI passed on fe41377. Scanner LF fix b2623ad, reproducible SKY-02 5edf9ae, local QA 55 routes and 37 assertions passed. Pilot active on 3000 and 3001. Do not stop unrelated processes. Updated head requires new CI and independent approval. NO-GO.

## 2026-12-29T16:11:00+03:00 · Skydive · IN_PROGRESS

Resumed 24cbe75. Reviewed matching, pnpm, tooling, localization, finance and document changes. See docs/MASTER_COMPLETION_TRACKER.md for acceptance evidence. Seven Semgrep findings cleared in a pinned targeted scan. PR #91 advanced to 1109a1c. Domestic direct request and history passed at 09665ac. Backend tests use isolated freightos_test with web 3102 and API 3301. The workstation's pilot and HTTPS edits remain separate. No deployment or merge.

## 2026-12-30T00:08:00+03:00 · Skydive · IN_PROGRESS

Through fdab345, core counts are 46 verified, 72 partial and three externally blocked. See tracker for individual workflow evidence. Independent review identified a tenant-only profile disclosure risk. API and selector now enforce partner visibility, two unit tests and driver-profiles.spec.ts passed. Restarted only the isolated test cluster on 58472 after session interruption. PR 91 passed CI at 1109a1c. New head needs CI and protected review.

## 2026-12-30T00:13:01+03:00 · Skydive · IN_PROGRESS

482d22a covers recurring lanes, five unit tests and a browser pass including the reviewed monthly warning. One fixture timed out during launcher startup, then passed unchanged. Pilot restarted on 3000/3001 with isolated clusters 58471/58472. Ready and map tiles passed. Docker engine unavailable, Valhalla UNAVAILABLE. P15 has not started. See tracker for 71 partial rows. No merge or deployment.

## 2026-12-30T12:39:00+03:00 · Skydive · IN_PROGRESS

Through 057fae3, 59 verified, 59 partial, three external core rows. PR 91 was green at 7b3c24e. Independent reviews informed driver link revocation, reporting scope resets, active road origin, deadline handling, traffic propagation and cache expiry. See the tracker and interim report for targeted checks. Prior Windows pilot is still responding after session resumption. No deployment or merge. Preserve local HTTPS edits.

## 2026-12-30T12:50:27+03:00 · Skydive · IN_PROGRESS

39246e8 synced #93 from main 1e93f8d without merging. Seven security gate tests, frozen lockfile and clean merge-tree preview passed. c758263 closes core 10 and 88. Two backend specs passed, then consolidation passed with the added page-shift regression after review. Web build and targeted lint passed. 61 verified, 57 partial, three external. Preserve local HTTPS files.

## 2026-12-30T12:56:47+03:00 · Skydive · IN_PROGRESS

f0470f0 adds private feedback. 63 verified, 55 partial, three external. Build, API compilation, targeted lint and both relevant backend specs passed. Review caught shared-trip privacy and migration baseline issues. Pilot test account lacks CREATEDB. Isolated ephemeral PostgreSQL 17 on 58586 passed test-upgrade.cjs (49 to 57 and fresh PostGIS) and was removed. Applied migration 57 to local pilot 58471 only after that check. PR 91 is conflict-free but behind main. No branch merge without authorization.

## 2026-12-30T13:03:15+03:00 · Skydive · IN_PROGRESS

4d84bd1 closes 67, 89, 90 and 93. 67 verified, 51 partial, three external. At f19d54a offline and security passed, quality failed SEC03. Three explicit permissions now match the controller matrix. Scope the exact seven seed identities to their two domains on reused databases. 28 integration tests passed after correction. Initial two carrier browser cases and score unit passed, post-review assignment removal covered by consolidation integration. Web tsc and API lint passed. Main ancestry update awaits authorization.

## 2026-12-30T18:03:30+03:00 · Skydive · IN_PROGRESS

User requested immediate wrap-up without long tests. PR 91 at 29ee1c9 passed all three CI checks, BLOCKED / REVIEW_REQUIRED. Local 84cbd41 and this record remain unpushed to avoid restarting CI. Bid comparison contract build, syntax and isolated own-versus-outsider query passed. #5 remains partial until browser and visual acceptance. Counts 67 verified, 51 partial, three external. Pilot localhost:3000/api/v1/ready returned 200. No merge, deployment or HTTPS staging.

## 2026-12-30T18:11:13+03:00 · Skydive · IN_PROGRESS

PR 91 update includes the two earlier local commits plus route economics, border declarations, actor-specific risk signals and matching tests through 86d28c1. Nine acceptance rows with evidence. 76 verified, 42 partial and three external. Targeted lint, four marketplace TS checks, contracts build, isolated matching and routing cases, four incident tests and 18 role checks passed. Independent review prompted separation of pre-membership denials. No long local suites per user request. Confirm remote CI before changing #5 or #12. Preserve all nine unstaged HTTPS files. No merge or deployment.

### 2026-12-31T01:47:30+03:00 · Skydive IN_PROGRESS

Through 09cf634 the web pilot has 97 verified core rows, 21 partial and three external. [PR 91](https://github.com/skairipa08/FreightOS/pull/91) passed quality, security and offline at 25f473e. New head CI remains to be checked. See [tracker](docs/MASTER_COMPLETION_TRACKER.md) for individual evidence.

Targeted checks covered consent-gated driver offers, temporary availability, trip signals, document classification, operations exceptions, fuel totals and alternative truck ranking. Migration 58 applied to isolated test and local pilot databases. Independent review led to tenant locking, fractional distance preservation and stale GPS response guards. Targeted TypeScript checks passed on four changed web panels. Full local regression and visual suites were skipped by request. New browser assertions await CI. Alerts require an active screen and road inputs. No commercial navigation or release approval.

### 2026-12-31T02:05:58+03:00 · Skydive IN_PROGRESS

Through 8c3f743 the [tracker](docs/MASTER_COMPLETION_TRACKER.md) records 118 pilot verifications, no partial core rows and three [external dependencies](docs/SKYDIVE_EXTERNAL_BLOCKERS.md). Production remains on hold. The previous PR head 0ea195f passed [quality](https://github.com/skairipa08/FreightOS/actions/runs/52856122887), [security](https://github.com/skairipa08/FreightOS/actions/runs/52856122914) and [offline](https://github.com/skairipa08/FreightOS/actions/runs/52856122915). New head checks and independent approval are required.

Local migrations 59–61 applied to the isolated test and pilot databases. Targeted checks passed for driver marketplace (4), operations integration (9), matching (3), freight import (1), lane estimates and dispatch (5), manual verification scope, runtime SEC03 matrix, TypeScript and lint on changed paths. GPS and scanner checks used fixtures. No physical device, full browser suite, performance benchmark or production deployment. Existing HTTPS edits remain outside this branch history.


### 2026-12-31T02:45:00+03:00 · Antigravity · BRAND-ZARVEKT · IN_PROGRESS

- **Worktree / Dal:** `D:/FreightOS-Worktrees/brand-zarvekt` (`feat/brand-zarvekt`, taban: `main` `51d562622e1a8b43cc70d862db6b963ccf8b8903`).
- **Yapılan değişiklikler:** `BRAND_CONFIG` (`packages/contracts/src/brand.ts`) ve `icon.svg` üzerinden `ZARVEKT` tek müşteri markası olarak uygulandı; tüm aktif müşteri yüzleri, metadata/Open Graph, e-posta/SMS şablonları, PDF/Excel dışa aktarımları ve ilgili testler güncellendi. Dahili kimlikler (`@freightos/*`, çerezler, `localStorage`, HTTP başlıkları, env var'lar, şema, tarihsel kayıtlar, yasal sürümler) kasıtlı olarak korundu.
- **Üretim kapısı:** **NO-GO** (`LIVE_DATA_PRODUCTION_GATE=false`). Kapsam: **yalnızca Türkiye (`TR-ONLY-01`)**.

### Görev kaydı

- Tarih ve saat: 2026-12-31T09:26:00+03:00
- Ajan: Antigravity
- Model: Gemini Helium (High)
- Sprint: `LEGACY-CLOSURE-01`
- Görev: Tarihsel teknik borç kapanışı, PR #87 ve 19 birleşmemiş dal denetimi, çelişkili durum/güvenlik belgelerinin mutabakatı ve `main` doğrulaması
- Başlangıç commit'i: `e5cfea5f9974bb732a2432557c39b25a37422e15` (`origin/main`)
- Bitiş commit'i: `chore/legacy-closure-01` PR ucu
- Git dalı: `chore/legacy-closure-01`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- İzole `D:/FreightOS-Worktrees/legacy-closure-01` çalışma ağacı `origin/main` (`e5cfea5`) üzerinden açıldı.
- `PR #87` (`global_localization_turkish_policy`) denetlendi; tüm gerekli değişiklikler (`scripts/check-i18n.mjs`, `<html lang="tr">`, API hata yerelleştirmesi, `dialog.tsx`, `api-client.ts`, `api-fetch.ts`) zaten `main` üzerinde olduğundan yorum eklenip **superseded** olarak kapatıldı.
- Kalan 19 birleşmemiş uzak dal dosya/yama bazında denetlendi; `origin/main` tüm gerekli `RE-FIX-01`, `Kratos`, `AI-01`, `ADMIN-01..08`, `RE-02..08`, `MAP-01` ve `main-cleanup` iyileştirmelerini içerir veya daha ileridedir (`admin/map.tsx` sahte harita yasağı nedeniyle kasıtlı kaldırılmıştır).
- `docs/security/main-ruleset.json` canlı GitHub `ruleset 30139330` (`required_approving_review_count: 0`) ile eşitlendi.
- `AGENTS.md`, `AGENT_HANDOFF.md`, `docs/MASTER_COMPLETION_TRACKER.md`, `docs/FEATURE_STATUS.md`, `docs/PROJECT_STATUS.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/SKYDIVE_EXTERNAL_BLOCKERS.md`, `docs/PRODUCTION_READINESS_CHECKLIST.md`, `docs/security/REPOSITORY_POLICY.md`, `docs/security/FINAL_SECURITY_AUDIT.md` ve `docs/security/SEC095.md` çelişkisiz hâle getirildi (`ZARVEKT`, `TR-ONLY-01`, `NO-GO`, `pnpm@10.34.10` ve `minimumReleaseAge: 10080` / `trustPolicy: no-downgrade` / `blockExoticSubdeps: true`).
- `apps/web/src`, `apps/api/src` ve `packages` genelinde müşteri yüzlü `FreightOS` sızıntısı (0) ve `TODO/FIXME/HACK/XXX` (0) doğrulandı.

#### Test sonuçları

- Build (`corepack pnpm build`): PASS (8/8 paket, Prisma generate + Next.js 16.5.1).
- Lint (`corepack pnpm lint`): PASS (0 hata, 3 mevcut `no-img-element` uyarısı).
- Real-map policy (`node scripts/check-real-map-policy.mjs`): PASS (0 ihlal).
- i18n (`corepack pnpm check:i18n`): PASS (`messages 86`, `presentationCopy 86`, `homeCopy 56`, `contentByLocale 33`).
- Typecheck (`corepack pnpm typecheck`): PASS.
- Unit test (`corepack pnpm test`): PASS (`277/277`, 0 fail, 0 skipped).
- Security gate tests (`python scripts/security/test-gates.py`): PASS (`7/7`).
- Dependency audit (`corepack pnpm audit --audit-level=low`): `No known vulnerabilities found` (`0` açık; PR #96 OSV bulgusu `GHSA-w4g8-mp59-hhc3`, `glob@15.0.14` + `minimatch@11.0.26` ve tam sürüm sabitli geçici `minimumReleaseAgeExclude` ile kapatıldı).
- Canlı önizleme yoklamaları: `127.0.0.1:3000` (`200`), `127.0.0.1:3200` (`200`), `127.0.0.1:8077/health` (`200`), `https://desktop-n7hg9id.taila343e5.ts.net/` (`200`), `https://desktop-n7hg9id.taila343e5.ts.net:8443/` (`200`).
- Integration / Migration / E2E / Image Scan / Recovery Drill: PR üzerindeki GitHub `quality` ve `security` CI koşularında doğrulanacak.

#### Kalan gerçek dış ve sahip engelleri

- `BLOCKED_EXTERNAL`: ID 64/80 (OCR), ID 110 (ERP sandbox), Caddy `v2.11.9` (`22` High; `go-jose/v3` `v3.0.5` için düzeltilmiş v3 yok — `CVE-2026-116587`), ticari rota/toll/trafik/hava sağlayıcıları (`HERE`, `PTV`, Open-Meteo), harici e-posta/SMS/AV/S3/TSP/eFTI, fiziksel iOS/Android cihaz testleri.
- `OWNER_REQUIRED`: `IND-31..39` kayıp kaynak raporu, `SEC05-07` imzalı provenance ve imzalama hazırlığı, harici alarm/saklama/yedekleme/rotasyon sahipliği, hukuki/KVKK ve canlı ticari onaylar, `minimumReleaseAgeExclude` geçici listesinin olgunluk sonrası (`2027-01-04`) temizliği ve üretim **GO** kararı (mevcut: **NO-GO**).
- `DEFERRED`: P2 genişleme (ID 122–170) ve `DEFERRED_LOCAL_BENCHMARK`.

### Görev kaydı

- Tarih ve saat: 2026-12-31T11:27:00+03:00
- Ajan: Antigravity
- Model: Gemini Helium (High)
- Sprint: SMART-REST-01 · Türkiye Ulusal Akıllı Mola ve Dinlenme Planlama
- Görev: Gerçek OSM Türkiye park/dinlenme kataloğu, `TR_KTY_M98` kuralları, akıllı mola planlayıcısı, Valhalla yol sapma ölçümü, harita/yönlendirme/filo/sürücü/planlama/sefer/sürücü portalı entegrasyonu ve önizleme kaynak doğrulaması
- Başlangıç commit'i: `0fdb3d0d5c07e3c2000be3af43e34ff9ac6d1fb5` (`origin/main`)
- Bitiş commit'i: `feat/smart-rest-01` PR ucu
- Git dalı: `feat/smart-rest-01`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- `infrastructure/valhalla/extract_tr_rest_facilities.py` ile `turkey-latest.osm.pbf` (`MD5: a1a0119710114b7ca5b20ec9da4b2c0d`, `ODbL-1.0`) verisinden **`895` gerçek Türkiye tesisi (`71` il)** çıkarıldı (`49` `VERIFIED_OSM_HGV`, `20` kapasiteli, `95` olanaklı; `4` sınır dışı sızıntı ve `1.610` özel/`hgv=no` kayıt elendi) ve `packages/routing/src/data/tr-rest-facilities-data.ts` olarak eklendi.
- `packages/contracts/src/smart-rest.ts` ve `driverRuleRegimeSchema` (`TR_KTY_M98`) eklendi; `packages/routing/src/driver-hours.ts` içine Karayolları Trafik Yönetmeliği Md. 98 yurt içi kuralları (`4,5s/45dk`, `9s` günlük tavan, `11s/9s` günlük dinlenme, `24s` haftalık dinlenme, `90s` 2 haftalık) eklendi.
- `packages/routing/src/tr-rest-facilities.ts`, `smart-rest-planner.ts` ve SSRF korumalı/önbellekli `valhalla-detour.ts` oluşturuldu (düz çizgi/Haversine yasak, canlı doluluk `UNAVAILABLE`, kapasite/ücret/etiketlenmemiş olanaklar dürüst `UNKNOWN`/`UNAVAILABLE`, manuel değişiklikte uyum uyarıları, CPIE ek yakıt/süre ve sıfır çifte sayım).
- `apps/web/src/app/api/rest-plan/route.ts` ve `apps/api/src/routing.ts` (`GET /api/v1/routing/rest-facilities`, `POST /api/v1/routing/rest-plan` — `VIEWER` redaksiyonu dâhil) eklendi.
- `FreightOSMap` üzerinde `rest_recommended` / `rest_alternative` işaretçileri, `SmartRestPanel`, `routing-workspace.tsx`, `drivers.tsx`, `fleet.tsx`, `planning.tsx`, `trips.tsx` ve `/driver/[token]` entegre edildi.
- `pnpm-workspace.yaml` tam sürüm olgunluk istisnaları denetlendi (`2027-01-01T21:53Z` / `2027-01-04T22:06Z` henüz dolmadığı için korundu).
- Canlı önizleme denetiminde port `3001`'in eski `D:\FreightOS-Worktrees\skydive` ve port `3000`'in eski `shipper_finance_regression_fix` çalışma ağaçlarından çalıştığı tespit edildi.

#### Test sonuçları

- Build (`pnpm build`): PASS (`8/8` paket, Prisma generate + Next.js 16.5.1).
- Typecheck (`pnpm typecheck`): PASS.
- Lint (`pnpm lint`): PASS.
- Unit test (`pnpm --filter api test` + hedefli yeniden koşu): PASS (`282/282`, `smart-rest.unit.test.js` `5/5`, `routing.time-env` + `ld07d-parking-border` `21/21`).
- Real-map policy (`node scripts/check-real-map-policy.mjs`): PASS (`0` ihlal).
- i18n (`node scripts/check-i18n.mjs`): PASS.
- Güvenlik (`semgrep`): Yeni 5 dosyada `0` bulgu.
- Canlı Valhalla 3.9.3 smoke testi (Tuzla → Adana): `891.268 km`, `539 dk`, `45 dk` zorunlu mola + `4 dk` gerçek yol sapması (`COMPLETE`, `245 TRY`).

### Görev kaydı

- Tarih ve saat: 2026-12-31T12:43:00+03:00
- Ajan: Antigravity
- Model: Gemini Helium (High)
- Sprint: ROUTE-ECONOMICS-01 · Rota Ekonomisi ve SMART-REST Denetim Kapanışı
- Görev: SMART-REST 5 denetim bulgusunun kapatılması, yetkili KGM/YİD 2026 tarife kaydı, `Decimal` güvenli rota ekonomisi motoru, API/UI entegrasyonu ve canlı doğrulama
- Başlangıç commit'i: `303ef5ac83cd0d5ce67731aa4f5f85538f272623` (`origin/main`)
- Bitiş commit'i: `feat/route-economics-01` PR ucu
- Git dalı: `feat/route-economics-01`
- Görev durumu: `AVAILABLE`

#### Yapılan çalışmalar

- `packages/routing/src/smart-rest-planner.ts`: Örneklemesiz tam geometri `TR-ONLY-01` kontrolü, `reachabilityStatus` (limit dolmadan erişilebilirlik), 3 iterasyonlu sapma kaynaklı ek mola yeniden planlaması, `TR_KTY_M98` kural uygulanabilirlik uyarıları, çift dinlenme maliyeti ve kısmi CPIE yükseltme engeli.
- `packages/routing/src/driver-hours.ts`: `TR_KTY_M98` için kayan 24 saat (`1440 dk`) `540 dk` sürüş tavanı.
- `packages/routing/src/valhalla-detour.ts` & `apps/web/src/app/api/rest-plan/route.ts`: Seçilen rota `objectives`/`avoidTolls`/`avoidFerry` ve araç kısıtları (`axleLoadsKg`, `totalAxleCount`, ADR fail-closed), `AtomicDemoQuotaCoordinator`, veri seti kapsamlı önbellek ve provenance doğrulaması.
- `packages/contracts/src/route-economics.ts`, `packages/routing/src/tr-toll-tariffs.ts`, `packages/routing/src/route-economics.ts`: `20` yetkili 2026 KGM/YİD PDF kaydı (`KDV_INCLUSIVE` brüt/net `Decimal` ayrımı, `checkedUntil: 2026-12-31`), `FASTEST`/`SHORTEST`/`NO_TOLL`/`LOWEST_ECONOMIC_COST`/`HIGHEST_PROFIT`/`BALANCED` sıralama, `Δ TRY / Δ km / Δ dk`, `TRY / kazanılan saat`, `tollFreeMatchesCheapest`, `VIEWER` redaksiyonu.
- `apps/web/src/app/api/route-economics/route.ts`, `apps/api/src/routing.ts` (`POST /economics/compare`, `GET /tariffs/tr`), `docs/security/SEC03_MATRIX.tsv`, `RouteEconomicsPanel` ve `routing-workspace.tsx` entegrasyonu.

#### Test sonuçları

- Build (`pnpm build`): PASS (`7/7` paket).
- Typecheck (`pnpm typecheck`): PASS.
- Lint (`pnpm lint`): PASS.
- `check-i18n.mjs` & `check-real-map-policy.mjs`: PASS (`0` ihlal).
- `semgrep`: Yeni 7 dosyada `0` bulgu.
- Unit test: `290/290` (`route-economics.unit.test.js` + `smart-rest.unit.test.js` güncel hedefli yeniden koşuda doğrulandı).

### Görev kaydı

- Tarih ve saat: 2026-12-31T23:33:00+03:00
- Ajan: Antigravity
- Model: Gemini Helium (High)
- Sprint: ROUTE-ECONOMICS-FIX-02
- Görev: 2027 KGM/YİD resmî tarife kaynak doğrulaması, tarihsel 2026 hash korunumu, varsayılan `LIVE_PROVIDER` kaldırma, sunucu tarafı geçerlilik/provenance sertleştirmesi, `Europe/Istanbul` gece yarısı/yıl geçişi doğrulaması ve regresyon testleri
- Başlangıç commit'i: `c7cde0e` (`origin/main`)
- Git dalı: `feat/route-economics-fix-02`
- Çalışma ağacı: `D:\FreightOS-Worktrees\route-economics-fix-02`
- Görev durumu: `REVIEW_REQUIRED` (NO-GO: `LIVE_DATA_PRODUCTION_GATE=false`)

#### Yapılan çalışmalar
- `2026-12-31T20:03:06Z` tarihinde `kgm.gov.tr/Sayfalar/KGM/SiteTr/Otoyollar/UcretlerYeni.aspx` üzerindeki 20 resmî PDF indirildi ve hepsinin `01/01/2027 Saat 00:00'dan itibaren geçerlidir` / `KDV dahil` olarak **yerinde** (`2026Gecis_Ucret/`, `2027Gecis_Ucret/` `HTTP 404`) güncellendiği doğrulandı.
- `packages/routing/src/tr-toll-tariffs.ts`: 20 tarihsel 2026 SHA-256 korundu (`matrixIngested: true`, `effectiveTo: '2026-12-31'`); 20 yeni 2027 kaynağı (`KGM_2027_01`, `BOT_2027_01`, `checkedUntil: '2027-01-01'`, `effectiveTo: null`, `matrixIngested: false`) ve 4 köprü tarifesi (`TURKISH_BRIDGE_TARIFFS_2027_VERIFIED`) eklendi.
- `packages/contracts/src/route-economics.ts`: `dataSourceKind` varsayılanı `'UNAVAILABLE'`; `departureAtIso`, `snapshotId`, `tollCrossingTimesIso`, `fuelDetourMinutes`, `fuelDetourCostTry`, `baseIncludesFuelDetour` eklendi.
- `packages/routing/src/route-economics.ts`: `trustedProvenanceByAltId` zorunluluğu, `rejectConflictingTariffClaims` (`RouteEconomicsValidationError`), `Europe/Istanbul` saat diliminde geçiş zamanı doğrulaması, `matrixIngested: false` fail-closed engeli ve çift sayım engelli yakıt/mola sapması entegrasyonu.
- `apps/api/src/routing.ts` ve `apps/web/src/app/api/route-economics/route.ts`: sunucu tarafı geçerlilik/provenance zorlaması, tenant-kapsamlı `snapshotId` doğrulaması, `400 CONFLICTING_TARIFF_VALIDITY_CLAIM` ve `sources2027` yayını.
- `apps/web/src/features/private-workspace/route-economics-panel.tsx` ve `routing-workspace.tsx`: `departureDate` → `+03:00` → UTC ISO düzeltmesi, `parentDataSourceKind`/`provenanceVerified` aktarımı, gerçek `tollCrossingTimesIso` aktarımı ve 2027 fail-closed uyarısı.
- `packages/routing/src/tr-national-intelligence.ts`: sabit `KGM_2026_PDF:` öneki `${row.tariffVersion}_PDF:` olarak güncellendi.

#### Doğrulama
- Hedefli birim testleri (`route-economics`, `smart-rest`, `fuel-intelligence`, `ld-fix-01`, `ld-fix-02`): `39/39 PASS`.
- `pnpm typecheck`: `12/12 PASS`.
- `pnpm lint`: `0` hata (`3` mevcut uyarı), `[REAL_MAP_STANDARD] OK`.
- `pnpm build`: `7/7 PASS`.
- `pnpm test`: `303/303 PASS`.
- `tests/e2e/routing.spec.ts`: `1 passed`, `1 skipped` (self-hosted canlı Valhalla testi).
- Çalıştırılmayanlar: DB entegrasyon/migration paketleri (şema değişikliği yok), canlı Valhalla E2E ve büyük benchmark'lar (`DEFERRED_LOCAL_BENCHMARK`).

#### Açık engeller
- 20 resmî 2027 PDF'den tam gişe matrisinin (12k+ satır) yeniden içe aktarılması (`matrixIngested: false` → fail-closed `PARTIAL`).
- Canlı sağlayıcı anahtarları (`HERE_API_KEY`, `PTV_API_KEY`, `CUSTOM_ROUTING_BASE_URL`), canlı yakıt fiyatı beslemesi ve üretim `NO-GO` kapıları (`LIVE_DATA_PRODUCTION_GATE=false`).

### Görev kaydı

- Tarih ve saat: 2027-01-01T13:26:00+03:00
- Ajan: Antigravity (Teamwork Orchestrator)
- Model: Gemini
- Sprint: `ZARVEKT-INTELLIGENCE-SCALE-01` · Wave 0 (PR #105 + PR #103 Entegrasyonu ve F1–F9 Denetim Kapanışı)
- Görev: PR #105 (`622174e`) + PR #103 (`dba557c`) birleştirme, `origin/main` (`e8ac509`, PR #106) mutabakatı ve F1–F9 dış denetim bulgularının adverseryal testlerle kapatılması
- Başlangıç commit'i: `5b94978` (`origin/main` → `e8ac509` merge edildi, M0 `5f039a4`)
- Git dalı: `feat/zarvekt-intel-wave0`
- Çalışma ağacı: `D:\FreightOS-Worktrees\zarvekt-intel-wave0`
- Görev durumu: `REVIEW_REQUIRED` (`LIVE_DATA_PRODUCTION_GATE=false`, `PILOT_OPERATIONAL_DOCUMENTS_ENABLED=false`, üretim **NO-GO**)

#### Yapılan çalışmalar
- **F1 (P0) & F6 (P1) & F9 (`route-economics`):** `deriveRouteEconomicsInputFromAlternative` `@freightos/routing` altında tekilleştirildi; `RoutingService.compareEconomics` `input.snapshotId` üzerinden tüm maliyet/mesafe/süre/vergi/kanıt/tarife alanlarını yetkili `RouteSnapshot` ile doğrulayıp kurcalamada `400 SNAPSHOT_INPUT_MISMATCH` döndürür ve client override'larda `FULL` / `netProfitTry` engeller (`H-06` `UNKNOWN` vergi bazı koruması korundu). Doğrudan TS çağrıları için `safeNonNeg` eklendi.
- **F2 (P1) & F9 (`trips.ts`, `vehicles.ts`, `authorization.ts`):** `Trips.overview` ve `Vehicles.list` ham SQL sorgularına `OrganizationMembership` (`userId`) `EXISTS` koşulu + `RepeatableRead` içi `if (!company) throw new NotFoundException()` atomik `404` koruması eklendi; eşzamanlı üyelik iptali ve `OrganizationGuard` `istanbulPeriod` / `idempotencyKey` denkliği `hardening-security.integration.test.ts` içinde test edildi.
- **F3 (P1) (`driver-hours.ts`):** Takvim haftası (`EU_561_2006`/`AETR` için `UTC`, `TR_KTY_M98` için `Europe/Istanbul` Pazartesi `00:00`) ile haftalık dinlenme çevrimi ayrıştırıldı; hafta ortası erken `fortnightlyDrive` sıfırlaması ve erken `break;` kaldırıldı; `TR_KTY_M98` rolling-24h soğuma dalı (`targetHeadroom` + `drivingIntervals` budama) ve `Branch 2` `waitMin` tabanlı sıfırlama düzeltildi.
- **F4 (P1) (`finance-ledger.ts`):** `FLEET_LIST_CAP = 100` kaldırıldı; `totals`/`completeTrips` tüm mutabakatlı seferlerden hesaplanırken `fleetPage`/`fleetLimit` sayfalama (`fleetPagination`) ve `FinanceOverviewPanel`/`FinanceVariance` sayfalama desteği eklendi (`/finance/overview` sayfa-1 URL uyumu korundu).
- **F5 (P1) & F9 (`matching/economics.ts`, `location.ts`, `matching.ts`):** `existingEstimate` yalnızca pozitif `currency` eşleşmesi ve uyumlu `fxSnapshot` (ilgisiz 3. taraf FX çiftlerinin aynı para birimli önbelleği kırmaması dahil) ile yeniden kullanılır; `parseNonNegativeFiniteDecimal`/`parseNonNegativeFiniteNumber` negatif/`null`/`""`/`"   "`/`NaN`/`Infinity` dönüş ve konum mesafelerini `DecimalError` olmadan reddeder; `enrichFinanceWithLiveData` yakıt değişikliğinde önbelleği geçersiz kılar.
- **F7 (P2) (`map-demo`, atlanan testler):** `GET /api/map-routing/demo?probe=1` motor/kapsama durumunu bildirir, `DuzceSakaryaDemo.tsx` `tilesReady && engineReady && valhallaReady` yokken sahte `POST` tetiklemez (`POST` `503` davranışı ve `consoleErrors` kontrolü sıkı korundu); tüm `.skip`/`skipUnless` kayıtları `docs/audits/WAVE0_SKIPPED_TESTS_CLASSIFICATION.md` ile sınıflandırıldı.
- **F8 (P2) (`trips.ts`, `trust-verification.ts`, `istanbul-time.ts`):** `istanbulDateAddDays` ve `expiringSoonCutoffIstanbul` ile 30 günlük belge vade kesmesi `Europe/Istanbul` (`21:00Z` sınırı) takvimine hizalandı.

#### Test sonuçları (Wave 0 Gate 1 — 13/13 GEÇTİ, Gate 2 — PASS)
- `corepack pnpm lint`: **PASS** (`2/2`, `0` hata, `[REAL_MAP_STANDARD] OK — 0 violations`)
- `corepack pnpm check:real-map`: **PASS** (`0 violations`)
- `corepack pnpm check:i18n`: **PASS**
- `corepack pnpm build`: **PASS** (`7/7`, `apps/web` `42/42` sayfa)
- `corepack pnpm typecheck`: **PASS** (`12/12`)
- `corepack pnpm test`: **PASS** (`preview/worker.test.cjs` `3/3`, `api` `329/329`)
- `node --test apps/web/src/lib/format-tr.unit.test.mjs`: **PASS** (`1/1`)
- `python -m unittest infrastructure/valhalla/test_gateway_audit.py infrastructure/valhalla/test_re03_truck_routing.py`: **PASS** (`16/16`)
- `python scripts/security/test-gates.py`: **PASS** (`11/11`)
- `corepack pnpm test:integration`: **PASS** (`33/33` dosya, `118 passed, 0 failed, 1 skipped` — Valhalla konteyner yokluğu `sprint-fix-04-closure:550`)
- `corepack pnpm test:migration`: **PASS** (`61` migration + yükseltme zinciri)
- `corepack pnpm test:e2e`: **PASS** (`77 passed, 3 skipped, 0 failed` — 3 altyapı atlaması `WAVE0_SKIPPED_TESTS_CLASSIFICATION.md` içinde)
- `corepack pnpm test:e2e:backend`: **PASS** (`17 passed, 0 failed, 0 skipped`)
- Gate 2 (Shard A, Shard B, Challenger ve son diff incelemeleri): **PASS** (`main` dalına inceleme/CI sonrası birleştirme için `REVIEW_REQUIRED` taslak PR açıldı).
