# FreightOS · LD-07A — Canlı Veri Boşlukları ve Kaynak Doğrulama Matrisi

**Tarih:** 2026-12-21  
**Taban:** `origin/main` `484ba73` (PR #43)  
**Dal:** `docs/ld-07a-source-matrix`  
**Kapsam:** LD-01–06 mevcut altyapısı ile 170 özelliklik ürün ağacı arasındaki **eksik / kısmi** canlı veri yeteneklerinin resmî, açık veya yetkili kaynaklarla doğrulanması. Yeni spekülatif adaptör eklenmemiş, ücretli servis satın alınmamıştır.  
**Üretim / ticari yayın kapısı:** `LIVE_DATA_PRODUCTION_GATE=false` · **NO-GO**

---

## 1. Veri Türü Ayrımı

- **LIVE:** Anlık/yakın gerçek zamanlı resmî veya lisanslı API yanıtı (ör. TCMB günlük XML, İBB `TI`, MET Norway Locationforecast 2.0).
- **HISTORICAL:** Geçmiş gözlem serisi veya arşiv (ör. İBB 48 × 5 dk geçmiş, EPDK eski tarihli kayıtlar).
- **STATIC:** Planlı aralıklarla güncellenen referans/tarife/harita (ör. KGM 2026 PDF matrisleri, Geofabrik OSM PBF, OSM `amenity=parking`).
- **UNAVAILABLE:** Açık/yetkili makinece okunabilir API bulunmayan veya lisans/anahtar bekleyen veri (**asla sıfır veya uydurma değer üretilmez**).

---

## 2. 2026-12-21 Canlı Örnek İstek Doğrulamaları (Mevcut Altyapı)

| Sağlayıcı | İstem / Uç Nokta | HTTP | Gecikme | Boyut / Şema | Gözlemlenen Kanıt |
|---|---|---:|---:|---|---|
| `TCMB_FX` | `GET .../kurlar/today.xml` | **200** | `9.812 ms` | `9.096 B` (`application/xml`) | `<Tarih_Date Tarih="21.12.2026">` — **LIVE** |
| `IBB_OPEN_DATA` | `GET .../TrafficIndex_Sc1_Cont` | **200** | `783 ms` | `31 B` (`application/json`) | `{"TI":78,"TI_An":80,"TI_Av":76}` — **LIVE** (yalnız İstanbul proxy) |
| `KGM_ROAD_CLOSURES` | `GET .../TrafigeKapaliYollar.aspx` | **200** | `3.457 ms` | `114.863 B` (`text/html`) | HTML bülten — **LIVE** (mevcut parser ile ayrıştırılıyor) |
| `MET_NORWAY` | `GET .../locationforecast/2.0/compact?lat=41.01&lon=28.98` | **200** | `742 ms` | `40.115 B` (`application/json`) | `updated_at: "2026-12-21T13:15:53Z"` — **LIVE** (CC BY 4.0) |
| `EPDK_FUEL_LPG` | `GET .../lpgBayiSatisFiyatBultenGunluk` *(parametresiz probe)* | **400** | `274 ms` | Hatalı istek | Mevcut `providers.ts` sorgu imzası gerekir; ayrıca `ERR-224` (429) riski açık |
| `EPDK_FUEL_PETROL` | `GET .../petrolPiyasasiIllereGoreAkaryakitFiyatlari?il=6` *(minimal probe)* | **400** | `39 ms` | Hatalı istek | Mevcut `providers.ts` parametre/tarih imzası gerekir; hafta sonu `200 null` ve 429 riski açık |

*(Not: Mevcut `TCMB_FX`, `IBB_OPEN_DATA`, `KGM_ROAD_CLOSURES`, `MET_NORWAY`, `EPDK` ve `Valhalla` adaptörleri yeniden yazılmayacaktır.)*

---

## 3. LD-07 Kaynak Boşluk Matrisi (Öncelikli 6 Alan)

| Alan | Mevcut LD-01–06 Durumu | Veri Türü | Resmî / Açık Kaynak Durumu | Kapsam / Sınır | Lisans / Maliyet / Kota | Yenileme / Hata Modu | Karar |
|---|---|---|---|---|---|---|---|
| **1. Ulusal Trafik (İstanbul dışı)** | `IBB_OPEN_DATA` yalnız İstanbul (`CITYWIDE_INDEX_PROXY`); `KGM_ROAD_CLOSURES` yalnız kapalı yol/çalışma | `LIVE` (İBB+KGM kapalı) / `UNAVAILABLE` (80 il akış hızı) | Türkiye genelinde halka açık ulusal DATEX II / NAP trafik akış API'si **yok** (`K-AUS` kurumsal düzeyde). | İstanbul dışı segment hızları ve canlı yoğunluk eksik | `TOMTOM_TRAFFIC` / `HERE` ticari sözleşme gerekir (ücretli) | `IBB`: 5 dk (stale `6s`); `KGM`: `6s` (stale `24s`). 80 il → `UNAVAILABLE` | **LD-07B:** KGM kapalı yol + İstanbul dışı `UNAVAILABLE` şeffaf kalsın |
| **2. İstasyon Bazlı Yakıt** | `EPDK_FUEL_PETROL` il bazlı medyan (canlı `1/81` + hafta içi 81 il cursor); `EPDK_FUEL_LPG` günlük bülten | `LIVE` (il/LPG) / `UNAVAILABLE` (pompa/istasyon) | EPDK'nın halka açık **istasyon bazlı Open API'si yok** (`data.gov.tr` yalnız rapor/lisans istatistikleri). Dağıtıcı web siteleri/kazıma ticari sözleşmesiz **yasaktır**. | İl ortalaması asla istasyon fiyatı olarak etiketlenemez | `FUEL_OPERATOR_AUTHORIZED` (B2B API sözleşmesi gerekir) | Günlük/48s; `429 ERR-224`, `200 null`, `400` hata modu | **LD-07C:** EPDK 81 il kapsamını tamamla; istasyon fiyatı yalnız yetkili B2B kontratla |
| **3. Tır Parkı / Mola Alanları** | LD-01–06'da yok | `STATIC` (OSM) / `LIVE` (AB NAP — Türkiye yok) | **OSM** (`amenity=parking` + `hgv=yes\|designated`, `fee`, `supervised`, `shower`, `toilets`) statik envanter için kullanılabilir. AB'de `DATEX II` / NAP (`Mobilithek`, `NDW`, `transport.data.gouv.fr`) canlı doluluk verir; **Türkiye'de ulusal canlı park API'si yok**. | Canlı doluluk & rezervasyon Türkiye'de **UNAVAILABLE** | OSM: `ODbL-1.0` (ücretsiz, atıf + share-alike hukuki inceleme); Overpass API hız limitli | Statik haftalık/aylık PBF çıkarımı (canlı doluluk yok) | **LD-07D:** Yerel `turkey-latest.osm.pbf`'ten statik tır parkı çıkarımı; doluluk `UNAVAILABLE` |
| **4. Sınır Kapısı Bekleme Süreleri** | LD-01–06'da yok | `UNAVAILABLE` (programatik API) / Gözlemsel (kamera/bülten) | Ticaret Bakanlığı / Trakya Gümrük (`trakya.ticaret.gov.tr`) günlük araç istatistikleri ve **UND** (`und.org.tr`) duyuruları var; **standart halka açık JSON/XML bekleme süresi API'si yok**. | Kapıkule, Hamzabeyli, İpsala kuyruk süreleri otomatik API ile doğrulanamıyor | Kazıma/CAPTCHA aşma **yasak**. Kurumsal veri paylaşımı/izin gerekir | Veri yoksa `UNAVAILABLE` (sıfır bekleme varsayılmaz) | **LD-07D:** Manuel/yetkili operasyon girdisi + `UNAVAILABLE` ayrımı; otomatik kazıma **yok** |
| **5. Yol ve Araç Kısıtları** | Valhalla 3.9.3 OSM kamyon kısıtları + `KGM_ROAD_CLOSURES` (52 aktif kayıt) | `STATIC` (OSM) / `LIVE` (KGM kapalı yol) / `UNAVAILABLE` (ticari doğrulama) | KGM kapalı yol HTML bülteni canlı çalışıyor (`HTTP 200`). Kamyon yükseklik/aks/ADR tünel kısıtları OSM etiketlerine bağlı; **ticari garanti için `HERE`/`PTV` yok**. | Kısıt etiketi eksik OSM segmentlerinde "uygun rota" garantisi verilemez | OSM `ODbL-1.0`; `HERE_API_KEY`/`PTV_API_KEY` ücretli | KGM: `6s`; Valhalla/OSM: `7–30g`. Belirsiz segment → uyarı | **LD-07B:** KGM kapalı yollarının coğrafi eşlemesi & belirsiz kısıt fail-closed etiketlemesi |
| **6. Geçiş Ücreti (Toll) Boşlukları** | 20/20 KGM/YİD 2026 PDF (`12.396` satır), `377/728` eşleşen gişe, `825,27 km` (%12,8) eksik OSM `toll=*` etiketi | `STATIC` (tarife) / `PARTIAL` (OSM eşleme) | Resmî PDF matrisleri tam; boşluk **OSM `toll=*` ve gişe koordinat/alias eşlemesinde** (`O-51` %52,9, `O-52` %22,4, `O-33` %9,6, `O-5` %6,1; Edirne `O-3` / Akıncı `O-4`). | Eksik/eşleşmeyen gişelerde ücret `null` (`PARTIAL`/`INCOMPLETE`) | KGM kamu tarifesi; OSM `ODbL-1.0` | PDF değişiminde elle/SHA-256 doğrulamalı yenileme | **LD-07C:** Alias/koordinat tamamlama + `TOLL_COVERAGE_PARTIAL` koruması |

---

## 4. Önerilen Uygulama Sırası (`LD-07B → LD-07C → LD-07D`)

1. **Öncelik 1 — `LD-07B` (Ulusal Trafik, Kapalı Yol ve Araç Kısıtları):**
   - Mevcut `KGM_ROAD_CLOSURES` parser çıktısını rota/uyarı katmanına bağla (sadece doğrulanmış eşleşmeler).
   - İstanbul dışı `IBB_OPEN_DATA` kapsamını `CITYWIDE_INDEX_PROXY` / diğer 80 il için açık `UNAVAILABLE` olarak koru.
   - Eksik OSM kamyon kısıt etiketlerinde fail-closed uyarı üret; çift sayım regresyon testlerini ekle.
2. **Öncelik 2 — `LD-07C` (Yakıt ve Toll Boşlukları):**
   - Mevcut `EPDK_FUEL_PETROL` 81 il cursor akışını `providers.ts` imzasıyla doğrula ve `EPDK` 400/429/null hata davranışını sıkılaştır.
   - İstasyon bazlı fiyat için yetkili B2B kontrat olmadan sahte/il-ortalaması etiketi üretme.
   - `O-3`, `O-4`, `O-51`, `O-52` gişe alias/koordinat boşluklarını (yalnız doğrulanmış OSM kaynaklarıyla) iyileştir.
3. **Öncelik 3 — `LD-07D` (Tır Parkı, Mola ve Sınır Bekleme):**
   - Yerel Geofabrik `turkey-latest.osm.pbf` üzerinden **statik** `amenity=parking` + `hgv=yes|designated` tesislerini çıkar (`LIVE` doluluk etiketi **verilmez**).
   - Sınır bekleme süreleri için izinli/manuel operasyon girdisi şeması tasarla; otomatik API bulunmadığından `UNAVAILABLE` vs ölçülen vs tahmin edilen ayrımını koru.
   - AB koridorlarında ileride `DATEX II` / NAP entegrasyonu için yalnızca arayüz sözleşmesini koru (spekülatif adaptör yazma).

---

## 5. Açık Engeller ve Kurucu Kararları

- **Ticari anahtar/sözleşmeler:** `HERE_API_KEY`, `PTV_API_KEY`, `TOMTOM_TRAFFIC`, `FUEL_OPERATOR_AUTHORIZED`, ticari `OPEN_METEO`.
- **Hukuki onay:** `ODbL-1.0` atıf/share-alike ve KGM/İBB ticari yeniden kullanım değerlendirmesi.
- **Mevcut PR bağımlılıkları:** [PR #44](https://github.com/skairipa08/FreightOS/pull/44) (Sprint 01 rapor), [PR #45](https://github.com/skairipa08/FreightOS/pull/45) (Sprint 01-FIX — `pull_request` CI yeşil; `push` koşusunda ilgisiz `documents.integration.test.js:455` flaky hatası görüldü), [PR #46](https://github.com/skairipa08/FreightOS/pull/46) (Sprint 02 rapor).
