# ADR-009: Provider-Agnostic Truck-Aware Routing, Automatic Toll Engine & Economic Integration

- **Status:** Accepted
- **Date:** 2026-12-12
- **Sprint:** Sprint 09 (`sprint/09-truck-routing-toll-engine`)
- **Author:** Antigravity / Gemini 4 Neon (High)

---

## 1. Bağlam ve Problem

Sprint 08 ve Sprint 08.5, ağır vasıta eşleştirme ve CPIE (`@freightos/cpie`) finansal hesaplama çekirdeğini güçlendirmiş; ancak gerçek karayolu ağı, ağır vasıta fiziksel/yasal kısıtları (yükseklik, genişlik, uzunluk, fiilî vs teknik azami ağırlık, aks yükü, ADR tünel kodu, LEZ), ülke ve işletmeci bazlı otomatik otoyol/vinyet/köprü/tünel geçiş ücretleri ve çok bacaklı alternatif güzergâh seçimi dışa açık değildi.

Sprint 08.5'te alınan bağlayıcı karar gereği kuş uçuşu, Haversine veya düz çizgi mesafe tahminleri operasyonel eşleştirme, dönüş yükü, boş kilometre, CPIE ve kullanıcıya sunulan rota çıktılarından kalıcı olarak yasaklanmıştır.

---

## 2. Alınan Mimari Kararlar

### Karar 1: Bağımsız `@freightos/routing` Domain Paketi ve Port/Adapter Sınırı

- Monorepo içindeki mevcut paket düzeni (`@freightos/contracts`, `@freightos/cpie`, `@freightos/matching`) korunarak yeni bir **`packages/routing` (`@freightos/routing`)** paketi oluşturuldu.
- **Gerekçe:** Ağ çağrıları, yeniden deneme/devre kesici politikaları ve sağlayıcıya özel parametre haritalama mantığı (`adapters/{here,ptv,custom,fixture}.ts`) ile deterministik iş kuralları (`toll-engine.ts`, `vehicle-profile.ts`, `cpie-bridge.ts`, `policy.ts`) birbirinden tamamen ayrıldı. Hem `apps/api` (sunucu tarafı PostgreSQL önbellek/kota + HTTP) hem de `apps/web` demo/test katmanları aynı sözleşme ve domain hesaplamalarını paylaşabilmektedir.
- Ticari sağlayıcılar (**`HERE`** Fleet Telematics / Routing v8 ve **`PTV_LOGISTICS`** Developer Routing v1), **`CUSTOM`** gateway ve yalnızca geliştirme/test/demo amaçlı **`FIXTURE`** adaptörü `RoutingProviderAdapter` arayüzü ve açık bir **`CapabilityRegistry`** üzerinden yönetilir.

### Karar 2: Bağlayıcı Mesafe Politikası ve Sağlayıcı Yokluğunda Güvenli Bozulma

- Haversine, düz çizgi veya katsayıyla mesafe üretimi domain çekirdeğinde yasaktır (`policy.ts`).
- Harici sağlayıcı anahtarı yapılandırılmadığında ve yalnızca test/demo flag'i (`ROUTING_ALLOW_FIXTURE`) kapalıyken sistem `PROVIDER_UNCONFIGURED` / `UNAVAILABLE` durumu döndürür; asla otomobil moduna veya yapay koordinat mesafesine düşmez.
- Kullanıcı tarafından sağlanan karayolu mesafeleri yalnızca `USER_PROVIDED` etiketiyle kabul edilir ve hiçbir zaman sağlayıcı geometrisi veya ticari rota kanıtı gibi sunulmaz.
- Aynı şehirdeki farklı kapı/adresler (`Istanbul Tuzla OSB` vs `Istanbul Hadımköy OSB`) otomatik `0 km` varsayılmaz; gerçek karayolu ayağı gerektirir.

### Karar 3: Ağır Vasıta Profili ve Kısıtların Doğrulanma Semantiği

- `vehicle-profile.ts`, çekici + dorse + fiilî yük kombinasyonundan toplam uzunluk/genişlik/yükseklik, çekici/dorse boş ağırlığı + yük ağırlığı (**fiilî toplam ağırlık**) ile **teknik azami kombinasyon ağırlığını** ayrı alanlarda türetir.
- `vehicleRestrictionsChecked: true` alanı **hiçbir zaman koşulsuz üretilmez**; eksik boyut/aks verisi veya sağlayıcı kapsam eksikliği durumunda ilgili boyut `NOT_CHECKED_MISSING_PROFILE` veya `UNKNOWN_PROVIDER_COVERAGE` olarak işaretlenir ve genel bayrak `false` kalır.
- Profil hash'i (`profileVersionHash`), yükleme/boşaltma noktaları, ara durak sırası, yük ağırlığı, kalkış zaman dilimi ve sağlayıcı sürümü birlikte önbellek anahtarını (`buildRouteCacheKey`) oluşturur.

### Karar 4: Otomatik Toll & Vinyet Engine ve Çifte Sayım Koruması

- `toll-engine.ts`, her geçiş olayını `chargeEventId`, `chargeKey`, `country`, `operator`, `chargeType`, `crossingAt`, `amount`, `currency`, `vignetteOwnership`, `coverageStatus` ve `manualOverride` alanlarıyla işler.
- Aynı hak geçerlilik penceresi içindeki vinyet tekrarları tekilleştirilirken (`deduplicated`), farklı zamanlı iki ayrı köprü/tünel geçişi (`chargeEventId` farkı) korunur; sağlayıcı özet satırları (`isParentSummary: true`) alt kalemlerle toplanmaz.
- Zaten sahip olunan (`EXISTING_VALID_VIGNETTE`) vinyetler nakit çıkışına (`cashOutflowAdditionalAmount`) yeniden eklenmez; yeni satın alma (`NEW_PURCHASE_REQUIRED`) ile muhasebesel dağıtım ayrılır.
- Bilinmeyen geçiş ücreti olan koridorlar `PARTIAL` / `UNAVAILABLE` kalır ve **asla sıfır ücret** varsayılmaz; Türkiye (`TR`), Sırbistan (`RS`) ve diğer harici doğrulama gereken koridorlar ülke kapsam matrisinde açıkça `EXTERNAL_VERIFICATION_REQUIRED` olarak tutulur.

### Karar 5: CPIE Tek Doğruluk Kaynağı, Çok Aşamalı 50k Tarama ve Kalıcı Snapshot

- `@freightos/cpie` tek finansal hesaplama motorudur; Routing Engine içinde finansal formüller yeniden yazılmaz (`cpie-bridge.ts`).
- Her alternatif bağımsız CPIE değerlendirmesine girer ve **eksik maliyetli (`UNAVAILABLE`/`PARTIAL`) rota hiçbir zaman tam kapsamlı (`FULL`) rotayı geçerek `LOWEST_ECONOMIC_COST` seçilemez**.
- Ülke bazlı maliyet dağıtımı (`PROPORTIONAL_BY_ROAD_KM_AND_DIRECT_COUNTRY_TOLL`, `allocatedOnlyNotAddedToTotal: true`) muhasebe görünümü sağlar ve toplam maliyete ikinci kez eklenmez.
- 50.000 ilanlık pazaryerinde `MatchingModule` çok aşamalı çalışır: (1) deterministik operasyonel SQL/domain filtreleme, (2) önbellek taraması, (3) tenant rota çağrı bütçesi (`routeBudget`) ve kota kontrolü (`QuotaTracker` + PostgreSQL `RoutingProviderUsage`) ile sınırlı gerçek rota hesaplaması, (4) CPIE ve (5) kapsam farkındalıklı sıralama (`scanScope`).
- Yetkili kullanıcıların yaptığı manuel toll düzeltmeleri orijinal otomatik hesaplanan snapshot'ı `originalAutoSnapshot` JSON sütununda ve `AuditLog` (`ROUTE_TOLL_OVERRIDDEN`) üzerinde değişmez biçimde korur.

### Karar 6: PostGIS Yerine Sürüm Kontrollü İlişkisel Şema + GeoJSON Geometrisi

- `infrastructure/database` imajında `postgis` eklentisi hazır olsa da bu sprintte mekansal poligon kesişimi veya geofence sorgusu gerekmediğinden yeni bir PostGIS geometri bağımlılığı (ve `prisma migrate` raw-geometry sürüklenmesi) **ertelenmiştir**.
- Rota polylineları (`LineString`) doğrulamalı JSON (`geometryJson`), mesafe ve zaman verileri ise PostgreSQL `CHECK` kısıtlı `RouteSnapshot`, `RouteAlternative`, `RouteLeg`, `RouteSegment`, `TollChargeEvent` ve `RouteEconomicEstimate` tablolarında tutulmaktadır. Sprint 09.5 geofencing ve rota sapma algılama (off-route) ihtiyaçlarında PostGIS indeksli kolonlar eklenebilir.

---

## 3. Alternatifler ve Sonuçlar

- **Artılar:**
  - Ticari API anahtarları olmadan tüm iş mantığı, CPIE entegrasyonu, güvenlik (`VIEWER` redaksiyonu ve cross-tenant izolasyonu) ve 50k performans bütçesi uçtan uca deterministik biçimde geliştirilip doğrulanabildi.
  - Canlı HERE veya PTV anahtarı tanımlandığında yalnızca ortam değişkeni yapılandırmasıyla aynı domain ve güvenlik katmanı üzerinden ticari adaptörler etkinleştirilebilir (canlı sözleşme ve ülke kapsam doğrulamasından sonra).
- **Kısıtlar / Dış Bağımlılıklar:**
  - Canlı ticari API anahtarları (`HERE_API_KEY`, `PTV_API_KEY`) sağlanmadığından gerçek ağ üzerindeki canlı koridor smoke testleri **`BLOCKED_EXTERNAL_PROVIDER`** olarak işaretlenmiştir ve canlı doğrulama yapılana kadar sistem production-ready ilan edilemez.
