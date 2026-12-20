# LD-03/04 · Ulusal Geçiş Ücreti ve Canlı Yakıt Zekâsı

- **Tarih:** 20 Aralık 2026
- **Dal:** `national_toll_fuel_intelligence` (taban: `origin/self_hosted_valhalla_turkey` / `3e2d0b1`, LD-01/02 ve RC-04 atasını korur)
- **Yayın Durumu:** **NO-GO** (üretim kapıları kapalıdır: `LIVE_DATA_PRODUCTION_GATE=false`)
- **İzole Doğrulama Ortamları:**
  - PostgreSQL 17 + PostGIS 3.5: `freightos-database-test-1` (`127.0.0.1:5434`, izole veritabanı `freightos_ld03_dev`)
  - Valhalla 3.9.3 + `tolls.sqlite` (`ld03`): `freightos-valhalla-valhalla-gateway-1` (`127.0.0.1:18077`, `turkey-probe-a1a01197`)

## 1. Ulusal Geçiş Ücreti Motoru (LD-03)

- **20/20 resmî 2026 KGM ve YİD PDF tam matrisi:** `scripts/extract-kgm-2026-tariffs.py` koordinat tabanlı (`page.get_text('words')`) ayrıştırıcıya yükseltildi.
  - **12.396 benzersiz tarife satırı** (`11.400` U-dönüşü olmayan giriş-çıkış çifti, `mono_warnings=0`, tamamı `KDV dahil / INCLUSIVE`).
  - **3 tarife sürümü:** `KGM_2026_01` (`2026-01-01`), `BOT_2026_07` (`2026-07-01`), `BOT_2026_10` (`2026-10-19`, Çeşmeli-Kızkalesi).
  - **Köprü çift ücret koruması (`STANDALONE` / `INCLUDED` / `EXTRA`):** Osmangazi (`O-5` yön bazlı: İstanbul→İzmir `EXTRA`, İzmir→İstanbul `INCLUDED`), YSS (`O-7` Kuzey Çevre yıldızlı satırlar `INCLUDED`) ve 1915 Çanakkale (`O-6` `INCLUDED`).
  - Kaynak SHA-256 kanıt manifesti: [`kaynaklar/LD-03_04/kgm-2026-provenance-manifest.json`](../kaynaklar/LD-03_04/kgm-2026-provenance-manifest.json) (ham PDF'ler depoya eklenmedi).
- **PostGIS + OSM + Valhalla eşlemesi:** `infrastructure/valhalla/extract_toll_assets.py` ve `build_toll_sqlite.py` ile `turkey-latest.osm.pbf` (`a1a0119710114b7ca5b20ec9da4b2c0d`) üzerinden:
  - **5 doğrulanmış ücretli köprü / 10 OSM way** (yanlış pozitif şehir içi bulvar/viyadükler ayıklandı).
  - **728 OSM gişe noktasından 350 eşleşen gişe** (`139` benzersiz adlandırılmış gişe).
  - **`D:/FreightOS-valhalla-data/toll/tolls.sqlite` (3,3 MB):** 20 kaynak, 12.396 fiyat, 10 köprü way, 350 gişe, 11 OSM eksik etiket koridoru.
  - **PostGIS `TollAssetLocation`:** 355 nokta (`SRID 4326`, GIST indeksli; `ST_DWithin(Osmangazi, 15km)` doğrulandı).
- **Bağımsız eksik OSM `toll=*` etiketi tespiti (`TollOsmGapFinding`):**
  - Türkiye geneli `6.427,22 km` otoyolun **`825,27 km`'sinde (`%12,8`) `toll=*` etiketi eksiktir**.
  - En yüksek boşluklar: **`O-51` (`147,7 km`, `%52,9`, HIGH)**, **`O-52` (`168,1 km`, `%22,4`, MEDIUM)**, **`O-33` (`10,5 km`, `%9,6`, MEDIUM)**, **`O-5` (`50,1 km`, `%6,1`, MEDIUM)**.
- **Domain ve Valhalla entegrasyonu:**
  - `packages/routing/src/tr-national-intelligence.ts`: `mapTruckProfileToKgmClass`, `evaluateTurkishKgmTariffEvents`, `estimateRouteFuelAndRefueling`.
  - `infrastructure/valhalla/gateway.py`: `tolls.sqlite` `ld03` şema desteği, `180 m` yakınlık eşlemesi, `INCLUDED`/`EXTRA` tekilleştirme, `OSM_TOLL_TAG_MISSING` uyarısı ve sıfır-maliyet engeli.

## 2. Canlı Yakıt Zekâsı (LD-04)

- **EPDK `petrolPiyasasiIllereGoreAkaryakitFiyatlari` düzeltildi ve canlı doğrulandı:**
  - Gerçek EPDK yanıtının **düz JSON dizisi** olduğu ve **2016 arşiv satırları** (`il=6`'da `316` satır!) içerdiği tespit edilip düzeltildi.
  - Satır bazlı tazelik (`LIVE <= 5 gün`, `FRESH <= 14 gün`, `STALE > 14 gün`) ve `365 gün` arşiv reddi ile **Ankara (`il=6`) için 186 güncel 2026 kaydı** (`2026-12-18`: Motorin `72,58–87,14 TRY/L`, Benzin 95 `66,81–76,04 TRY/L`) alındı.
- **EPDK LPG günlük bülteni canlı:** `Otogaz=47,558750 TRY/L` (`2026-12-20`).
- **Yetkisiz kaynaklar dışarıda tutuldu:** `api.opet.com.tr` ve web kazıma kaynakları ticari API sözleşmesi olmadığı için bağlanmadı. Ayrıntı: [`kaynaklar/LD-03_04/FUEL_SOURCES_TR.md`](../kaynaklar/LD-03_04/FUEL_SOURCES_TR.md).
- **Yeni API uç noktaları:** `GET /api/v1/live-data/reference-bundle`, `GET /api/v1/live-data/toll-assets`, `GET /api/v1/live-data/toll-gaps`, `POST /api/v1/live-data/fuel/import`.

## 3. CPIE, Routing ve Tüm Türkiye Haritası

- **`getReferenceBundle()` + `@freightos/cpie` yönlü kur düzeltmesi:** `convert()` birebir `from -> to` çifti aradığı için TCMB `2026/239` kurlarında hem `EUR -> TRY` (`55,032200`) hem ters **`TRY -> EUR` (`0,01817118`)** çifti üretilir.
- **`apps/api/src/routing.ts`:** Manuel girdi ve şirket profili değerleri **her zaman önceliklidir**; eksik FX/yakıt alanları yalnız doğrulanmış, taze ve ticari yetkili canlı kayıtlardan tamamlanır.
- **Tüm Türkiye Haritası (`PilotMap`):** `apps/web/public/turkey-roads.geojson` (`7.053` otoyol/ana yol segmenti, `1,1 MB`, ODbL) + `apps/web/public/turkey-toll-assets.json` (`5` köprü + `139` gişe, `15,8 KB`).

## 4. Canlı Koridor, Güvenlik ve Doğrulama Kanıtları

| Koridor | Araç | Mesafe / Süre | Bilinen KGM 2026 Ücreti (TRY) | Önemli Doğrulama |
| --- | --- | ---: | ---: | --- |
| Tekirdağ → Çanakkale | 40t TIR (Sınıf 4) | `162,46 km` / `102 dk` | **`3.705,00`** | 1915 Çanakkale Köprüsü **tekilleştirildi** (çift ücret yok) |
| İstanbul → Ankara | 40t TIR (Sınıf 4) | `521,28 km` / `315 dk` | **`3.127,00`** | `YSS` köprüsü tekilleştirildi; yakıt: `161,60 L × 87,10 = 14.075,08 TRY` (`€255,76`) |
| İstanbul → Ankara | 3,5t VAN (Sınıf 2) | `520,91 km` / `314 dk` | **`1.652,00`** | Doğru araç sınıfı ayrımı (Sınıf 2 < Sınıf 4) |
| İstanbul → Bursa / Ters Yön | 40t TIR (Sınıf 4) | `220,01` / `221,84 km` | **`5.087,00`** | `OSM_TOLL_TAG_MISSING` + Osmangazi/YSS/O-4/O-5 |
| Ankara → Mersin | 40t TIR (Sınıf 4) | `485,50 km` / `304 dk` | **`338,00`** (kısmi) | `TOLL_ARCHIVE_VERIFIED_PARTIAL_CORRIDOR` |
| Edirne → İstanbul / Adana → Gaziantep | 40t TIR (Sınıf 4) | `237,61` / `210,76 km` | `null` (`INCOMPLETE`) | Sıfır ücret varsayılmadı (`TOLL_COVERAGE_INCOMPLETE`) |

- **Güvenlik ve Rollback:** Berlin kapsam dışı → `422 OUTSIDE_COVERAGE`; sahte `Origin` CSRF → `403`; Semgrep (`scripts/semgrep-trust.yml`, 8 dosya) → **0 bulgu**. Sıfır kesintili Valhalla rollback: `turkey-probe-a1a01197` (`1.816` tile) → `marmara-v1-a1a01197` (`260` tile) → `turkey-probe-a1a01197` (`1.816` tile) **PASS**.
- **Test ve Derleme:**
  - `31/31` Prisma migration (PostGIS 3.5 dahil) **PASS** · Toplam `12.611` kalıcı kayıt + `355` PostGIS asset + `11` gap koridoru.
  - `pnpm typecheck`: **12/12 PASS** · `pnpm lint`: **2/2 PASS** · `pnpm --filter web build`: **55/55 sayfa PASS**.
  - Birim testleri (`ld03-04`, `ld02`, `live-data`): **18/18 PASS**; `cpie` / `matching` / `routing`: **PASS**.

## 5. Açık Engeller (`NO-GO`)

1. **`EPDK_PARTIAL_PROVINCE_COVERAGE`:** Pazar günleri bazı iller (`il=34`) `200 null` döndürmektedir; hafta içi düşük frekanslı (günlük) senkronizasyon ve gerekirse kurumsal EPDK EBİS erişimi gerekir.
2. **`TOLL_GATE_COORDINATE_GAPS`:** `728` OSM gişesinden `350`'si eşleşti; Edirne (`O-3`), Adana-Gaziantep (`O-52`) ve Akıncı (`O-4`) gişelerinin tam koordinat/alias eşlemesi ve saha HGS doğrulaması kalan iyileştirmedir.
3. **`ODBL_LEGAL_REVIEW`:** ODbL 1.0 atıf ve share-alike hukuki onayı üretim öncesi zorunludur.
4. **`COMMERCIAL_TRUCK_VALIDATION` / `LIVE_TRAFFIC_UNAVAILABLE`:** `HERE_API_KEY` / `PTV_API_KEY` ve canlı trafik lisansı yoktur.
5. **`FULL_E2E_SUITE_NOT_EXECUTED`:** Tam tarayıcı E2E ve `test:integration` paketi ayrı E2E çalışma ortamında çalıştırılmamıştır.
