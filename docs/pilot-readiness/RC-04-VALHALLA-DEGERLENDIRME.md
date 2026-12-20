# FreightOS RC-04 · Sağlayıcı Hazırlığı ve Self-Hosted Valhalla Değerlendirmesi (Türkiye / Marmara)

- **Tarih:** 20 Aralık 2026
- **Kapsam:** HERE, PTV, TomTom, kendi barındırılan Valhalla (`infrastructure/marmara/`), MET Norway, İBB Açık Veri, Netgsm/Twilio SMS ve Resend/Webhook e-posta.
- **Yayın Durumu:** **NO-GO** (canlı ticari API anahtarları ve HGS/köprü saha doğrulaması bekleniyor).

## 1. Uygulama İş Akışlarına Bağlanan Adaptörler (RC-04 Faz 3)

| Adaptör / Bileşen | Önceki Durum (RC-03) | RC-04 Faz 3 Bağlantısı | Birim Maliyet Ölçümü |
| --- | --- | --- | --- |
| `SmsProvider` (`Netgsm`, `Twilio`, `Sandbox`, `Unconfigured`) | `driver-portal.ts` yalnız `SANDBOX` yazıyordu | `createSmsProvider` fabrikası eklendi; `createLink` ve `sendDocumentSmsSandbox` gerçek adaptöre bağlandı. Dış çağrı DB işlemi **dışında** yapılır; üretimde anahtar yoksa `BLOCKED_PROVIDER` (fail-closed) döner. `SmsDispatchStatus` enum'una additive `SENT` eklendi (`202612200004_sms_dispatch_sent_status`). | `resolveConfiguredUnitCost(..., 'sms')` bağlı; tanımsızsa `null` (sıfır değil). |
| `RoutingService` (`HERE`, `PTV`, `CUSTOM`) | `ServiceMeterEvent` `rateMinor=NULL` yazıyordu | `routing` ve `traffic` kayıtlarına `resolveConfiguredUnitCost` bağlandı. | Tanımsızsa `null`; `units * rateMinor` tam tamsayı minor birim. |
| `DataPortabilityService` (ZIP dışa aktarım) | `rateMinor=NULL` yazıyordu | MB birimli ZIP dışa aktarım depolama kaydına `resolveConfiguredUnitCost(..., 'storage')` bağlandı. (`documents.ts` bayt birimli kayıtlar, birim uyumsuzluğu riskine karşı `null` bırakıldı.) | `PROVIDER_UNIT_COST_STORAGE_MINOR` = MB başına tanımlıysa uygulanır. |
| `LocalMail` (`Resend`, `Webhook`, `LocalMailbox`, `Unconfigured`) | `LOCAL_MAILBOX` üretimde kapalı, `Resend`/`Webhook` bağlı | Korundu; SPF/DKIM/DMARC ve `RESEND_API_KEY` bekleniyor. | Doğrudan kiracı dışı auth e-postaları ortak gider (`isSharedOverhead`) olarak izlenmelidir. |

## 2. Yasal Erişilebilir Dış Uç Nokta Doğrulamaları (20.12.2026)

| Uç Nokta | Sonuç | Not |
| --- | --- | --- |
| `https://data.ibb.gov.tr/api/3/action/package_search?q=trafik&rows=2` | **HTTP 200 OK** (20 veri seti) | İBB Açık Veri Lisansı (`ibb-license`). Canlı kamyon hız sertifikasyonu yerine geçmez. |
| `https://download.geofabrik.de/europe/turkey/turkey-latest.osm.pbf` | **HTTP 200 OK** (`657.425.129` bayt ≈ **627 MiB**, Son güncelleme: `19 Dec 2026 23:59:44 GMT`) | ODbL lisansı (atıf ve share-alike kuralları geçerli). |
| `https://api.met.no/weatherapi/locationforecast/2.0/compact` (`evaluation@example.com`) | **HTTP 403 Forbidden** | Beklendiği gibi yer tutucu iletişim adresi reddediliyor; gerçek `MET_NORWAY_CONTACT` onayı zorunludur (CC BY 4.0). |
| `infrastructure/marmara/test_tomtom.py` | **3/3 PASS** (`0.000s`) | Çevrimdışı TomTom doğrulama kontrolleri geçti. |
| HERE / PTV / TomTom canlı karşılaştırma | **BLOCKED_EXTERNAL_PROVIDER** | `HERE_API_KEY`, `PTV_API_KEY`, `TOMTOM_API_KEY` ortamda yok. Kuş uçuşu veya binek araç rotası **kesinlikle** ikame edilmedi. |

## 3. Self-Hosted Valhalla Değerlendirmesi (Türkiye / Marmara)

Depoda `infrastructure/marmara/` altında **mevcut** bir `pyvalhalla==3.9.3` Marmara pilot ağ geçidi (`build.py`, `places.py`, `roads.py`, `check.py`, `gateway.py`, `test_tomtom.py`) bulunmaktadır. Yeni bir kopya oluşturulmamış, mevcut mimari değerlendirilmiştir:

- **Lisans uyumu:** Valhalla motoru **MIT** (ticari kullanıma açık). OSM ham verisi (`turkey-latest.osm.pbf`) **ODbL** (atıf ve türetilmiş veri kuralları hukuken onaylanmalıdır).
- **Veri ve kaynak ihtiyacı (Türkiye tam extract):**
  - Ham PBF: **~627 MiB** (20.12.2026 Geofabrik canlı HEAD ölçümü).
  - Derlenmiş Valhalla tile arşivi: **~1,5–2,5 GB** disk (tahmini; Marmara alt kümesi çok daha küçüktür).
  - Çalışma zamanı RAM (`mmap`): **2–4 GB** yeterli; NVMe SSD önerilir (RAM disk zorunlu değil).
  - Derleme (`valhalla_build_tiles`) RAM: **4–8 GB** (ayrı build ortamı veya zamanlanmış worker önerilir).
- **Ağır vasıta kısıtları ve HGS/geçiş kapsamı:**
  - `truck` maliyet profili `maxweight`, `maxheight`, `maxwidth`, `maxlength`, `maxaxles` ve `hazmat` OSM etiketlerini destekler; ancak Türkiye yerel saha etiket bütünlüğü tam sertifikalı değildir.
  - **Otomatik HGS / köprü ücreti (YSS, Osmangazi, Çanakkale, KGM)** Valhalla içinde **yerleşik değildir**. `toll=yes` işaretlemesi mevcuttur fakat aks/dingil mesafesine dayalı resmi HGS tarifesi için `infrastructure/marmara/` KGM SQLite eki veya ticari sağlayıcı (`HERE`/`PTV`) gerekir.
- **Maliyet düşürme rolü (öneri):**
  - **Pilot / Büyüme hibrit stratejisi:** Sık sorgulanan iç Marmara ön-eleme ve aday sıralamasında self-hosted Valhalla (yüksek sorgu hacminde marjinal €0 API maliyeti, sabit ~€15–25/ay sunucu), kesin geçiş ücreti/HGS ve bağlayıcı kamyon kısıtı doğrulamasında ise **HERE Routing v8** (aylık 5.000 gelişmiş kamyon ücretsiz kotası) + **PTV** yedekleme önerilir.
  - **Güvenlik sınırı:** Herkese açık demo Valhalla/OSRM uç noktaları üretimde **asla** kullanılmaz. Canlı ticari doğrulama olmadan "en ucuz rota" veya "kamyon navigasyonu" iddiası açılmaz.
