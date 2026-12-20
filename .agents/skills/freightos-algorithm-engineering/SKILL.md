---
name: freightos-algorithm-engineering
description: Mühendislik standardı; FreightOS'ta Sprint 08+ deterministik eşleştirme, zaman çakışması, boş kilometre ve CPIE tabanlı ekonomik değerlendirme algoritmaları tasarlanırken veya test edilirken kullanılır.
license: MIT (FreightOS proje içi yerel skill)
metadata:
  author: FreightOS
  version: "0.1.0"
  scope: Sprint 08+ Backend & CPIE Algorithm Standard
---

# FreightOS · Algoritma Mühendisliği Standardı

Bu skill, FreightOS'un Avrupa karayolu yük taşımacılığı çekirdeği için (özellikle Sprint 08 araç–yük–treyler–sürücü eşleştirmesi ve Sprint 09+ rota/maliyet optimizasyonu) mühendislik standardını tanımlar.

> **Kapsam ve ürün kuralı:** Bu belge bir uygulama veya nihai ürün kararı değildir. Doğrulanmamış puanlama ağırlıkları, eşik değerleri veya eşleştirme formülleri kesin ürün kararı olarak kabul edilemez; her sprintte `kaynaklar/` ve kullanıcı onayıyla doğrulanmalıdır.

---

## 1. Deterministik Algoritma Tasarımı

- Aynı girdiler, aynı katalog revizyonu, aynı kur ve aynı CPIE profil anlık görüntüsü her zaman **bit düzeyinde aynı** sonucu üretmelidir.
- Algoritma çekirdeği içinde `Math.random()`, `Date.now()`, rastgele UUID, yerel saat dilimi varsayımı veya ağ/veritabanı yan etkisi bulunmamalıdır.
- Zaman bağımlı kurallar (geçerlilik tarihi, zaman penceresi) dışarıdan açıkça geçirilen UTC anı (`timestamptz(3)`) veya yükleme günü (`date`) parametresi üzerinden çalışmalıdır.
- Eşitlik bozma (tie-breaking) kuralı açık ve kararlı olmalıdır (örneğin birincil skor → boş kilometre → kanıt düzeyi → kimlik sırası).

## 2. Çok Kriterli Eşleştirme

Eşleştirme motoru aday çiftleri veya üçlüleri (yük × motorlu araç × isteğe bağlı treyler × sürücü) tek bir kara kutu puanına sıkıştırmadan önce aşamalı olarak değerlendirmelidir:

1. **Kapsam ve yetki filtresi:** Yalnızca aynı yetkili organizasyon (`X-Organization-Id`) veya onaylı pazaryeri görünürlüğü içindeki varlıklar aday havuzuna girer.
2. **Zorunlu uygunluk elemesi (hard constraints):** Fiziksel, yasal, takvimsel veya operasyonel olarak imkânsız eşleşmeler elenir.
3. **Tercih ve ekonomik puanlama (soft criteria):** Yalnızca zorunlu koşulları geçen adaylar puanlanır ve sıralanır.

## 3. Zorunlu Koşullar ve Tercih Kriterlerinin Ayrılması

- **Zorunlu koşullar (elenme nedeni üretir):**
  - Araç/treyler gövde tipi ve ekipman uyumu (soğutucu, ADR, mega/standart dorse vb. ürün ağacı kuralları).
  - Azami yük kapasitesi (`payloadKg`), dingil/brüt ağırlık sınırı ve hacim/palet kısıtı.
  - Zaman aralığı uygunluğu (`[yükleme, teslimat)` çakışmaması, bakım/izin/arşiv durumu).
  - Sürücü ehliyet/yetki ve operasyonel uygunluk durumu.
- **Tercih kriterleri (sıralama skoru üretir):**
  - Boş kilometre (`emptyKm`) ve yaklaşma süresi.
  - CPIE tahmini net katkı marjı / kârlılık ve teklif eşiği uyumu.
  - Dönüş yükü veya filo dengesi uyumu (varsa).
- Zorunlu bir koşul ihlali asla yüksek kâr veya düşük boş kilometre ile telafi edilemez.

## 4. Ağırlıklı Puanlama

- Ağırlıklar sabit kodlanmış sihirli sayılar yerine sürümlenebilir ve denetlenebilir bir yapılandırma nesnesi (`weightsVersion` / profil) olarak tanımlanmalıdır.
- Toplam ağırlıkların `1.0` (veya `100`) toplamına normalize edildiği çalışma anında ve şemada (`Zod`) doğrulanmalıdır.
- Önerilen varsayılan veya örnek ağırlıklar ürün ekibi ve saha kalibrasyonu (Sprint 11–12) tarafından onaylanana kadar **deneysel/taslak** olarak işaretlenmelidir.

## 5. Normalizasyon

- Farklı birimlerdeki metrikler (km, EUR, dakika, yüzde) birleştirilmeden önce açık alt/üst sınırlar (`min-max` veya hedef banda göre kırpılmış `[0, 1]` ölçeği) ile boyutsuz hale getirilmelidir.
- Sıfıra bölme (`denominator === 0`) ve tüm adayların eşit olduğu dejenere durumlar (`max === min`) açıkça ele alınmalıdır; böyle bir durumda ilgili kriter tüm adaylara nötr (ör. `0.5` veya `0`) katkı vermelidir.
- Parasal ve kritik oran hesapları `@freightos/cpie` içindeki `Decimal` (`precision: 38`, `ROUND_HALF_UP`) disipliniyle uyumlu olmalı; kayan nokta (`number`) yalnızca son görsel sunum veya kanıtlanmış performans kritik normalize sıralama adımında taşma/hassasiyet kaybı olmayacak şekilde kullanılmalıdır.

## 6. Açıklanabilir Karar Mekanizmaları

- Her eşleştirme önerisi yalnızca sıralı bir kimlik listesi değil, **yapılandırılmış karar gerekçesi** döndürmelidir:
  - Geçilen ve kalınan zorunlu koşullar (`reasonCode`).
  - Her tercih kriterinin ham değeri, normalize edilmiş puanı ve ağırlıklı katkısı.
  - Kullanılan CPIE tahmin özeti, kaynak kanıt düzeyi (`A`/`B`/`C`/`U`) ve eksik maliyet kalemleri (`MISSING`).
- Kullanıcıya sunulan açıklamada gerçek karayolu/rota verisi yoksa mesafe kesinlikle `UNAVAILABLE` (bilinmiyor) olarak işaretlenmelidir. Kuş uçuşu, Haversine veya düz çizgi mesafeleri FreightOS'un operasyonel eşleştirme, dönüş yükü, boş kilometre, ekonomik sıralama, CPIE veya kullanıcıya sunulan rota mesafesi hesaplamalarında **kesinlikle kullanılmayacaktır**.

## 7. Eksik Veri Yönetimi

- `@freightos/cpie` ilkesi gereği eksik girdi **asla sıfır maliyet veya sıfır tüketim** olarak sessizce varsayılmaz.
- Maliyet kalemi, tüketim eğrisi veya geçerli kur eksikse sonuçta `MISSING` / `incomplete` durumu açıkça işaretlenir; kesin teklif/kârlılık sıralamasında tam kapsamlı adaylar ile eksik kapsamlı adaylar birbirine karıştırılmamalıdır.
- Aracın konum bilgisi, dorse bağlantısı veya yükleme zaman penceresi eksikse aday ya zorunlu elemede gerekçeli olarak elenir ya da açık bir "eksik veri uyarısı" bayrağıyla ayrı grupta gösterilir.

## 8. Düşük Güvenli Kaynakların Ayrılması

- FreightOS veri güven hiyerarşisi (`A` doğrulanmış filo/ölçüm, `B` doğrulanmış teknik katalog/üretici, `C` sentetik/araştırma örneği, `U` doğrulanmamış/süresi dolmuş) eşleştirme skorunda ve sunumda korunmalıdır.
- `U` düzeyindeki kaynaklar deterministik CPIE hesaplamasında geçerli kaynak sayılmaz (`validSource`).
- `C` düzeyindeki (sentetik/katalog eksikliği olan) tahminler, `A`/`B` düzeyindeki tahminlerle aynı güven derecesindeymiş gibi sunulmamalı; gerekirse sıralamada ayrı güven etiketi veya ceza/ayrım katmanı taşınmalıdır.

## 9. Kapasite ve Ekipman Uyumluluğu

- Motorlu araç (çekici/kamyon) ile treyler (dorse) kapasitesi ve teknik özellikleri ayrı modellenmeli ve doğrulanmalıdır.
- Çekici + dorse birleşiminde etkin taşıma kapasitesi, ikilinin kısıtlarının kesişimi/minimumu üzerinden hesaplanmalıdır.
- Yükün gerektirdiği ekipman (ör. sıcaklık kontrolü, tehlikeli madde, yükleme rampası/ekipmanı) araç veya treyler özellik kümesinin alt kümesi olmalıdır.

## 10. Araç ve Sürücü Zaman Çakışmaları

- Mevcut `TripsModule` / `OperationsStore` kuralına uygun olarak zaman aralıkları yarı-açık `[yükleme, teslimat)` biçiminde ele alınır.
- İki zaman aralığı `[a1, b1)` ve `[a2, b2)` şu koşul sağlandığında çakışır: `a1 < b2 && a2 < b1`.
- Eşleştirme motorunda aday elenirken yalnızca mevcut seferler değil, bakım/izin/arşiv pencereleri ve bir önceki seferden sonraki yükleme noktasına yaklaşma (`deadhead` / `emptyKm`) süresi de kontrol edilmelidir.
- Öneri anındaki uygunluk ile rezervasyon/atama anındaki nihai yazma işlemi arasında zaman farkı olabileceğinden, nihai atama her zaman PostgreSQL `Serializable` işlemi ve kısmi benzersiz indekslerle korunmalıdır.

## 11. Boş Kilometre Optimizasyonu ve Bağlayıcı Rota/Mesafe Kuralı

- Boş kilometre (`emptyKm`), aracın/treylerin referans konumundan (mevcut konum veya önceki seferin teslimat noktası) yükleme noktasına olan mesafedir.
- **Bağlayıcı kural:** Kuş uçuşu, Haversine veya düz çizgi mesafeleri operasyonel eşleştirme, dönüş yükü, boş kilometre, ekonomik sıralama, CPIE veya kullanıcıya sunulan rota mesafesi hesaplamalarında kesinlikle kullanılmaz. Gerçek karayolu mesafesi mevcut değilse durum açıkça `UNAVAILABLE` (bilinmiyor) olarak işaretlenir; bilinmeyen boş mesafe veya aynı şehir bulunması otomatik olarak `0 km` sayılmaz.
- **Sprint 09 zorunlu kamyon rotası mimarisi (PTV Logistics / HERE uyumlu, sağlayıcıdan bağımsız):**
  - Gerçek harita ağı üzerinden tıra özel rota hesaplama ve otomatik karayolu mesafesi.
  - Yüklü ve yüksüz (yaklaşma / boş dönüş) yol bölümlerinin ayrı hesaplanması.
  - Sağlayıcıdan gelen alternatif güzergâhların haritada gösterilmesi; en hızlı, en kısa ve en düşük tahmini ekonomik maliyetli geçerli rotaların karşılaştırılması.
  - Otomatik geçiş ücretleri (toll) ve araç özelliklerine (dingil, yükseklik, ağırlık, ADR/tünel) bağlı rota kısıtlamalarının doğrudan CPIE ve eşleştirme motoruna entegrasyonu.
  - Kullanıcı manuel olarak kilometre girmek zorunda kalmamalıdır.
- Optimizasyon yalnızca boş kilometreyi değil, **boş + yüklü toplam sefer kârlılığını** (CPIE) birlikte değerlendirmelidir; daha kısa boş kilometre daha düşük toplam kâr üretebilir.

## 12. CPIE Ekonomik Değerlendirmesi

- Ekonomik değerlendirme doğrudan `@freightos/cpie` saf hesaplama çekirdeğini (`calculateTrip`) kullanmalıdır; API veya eşleştirme katmanında paralel/kopya maliyet formülü yazılmamalıdır.
- Değerlendirme çıktısı en az şu göstergeleri taşımalıdır: tahmini toplam maliyet, gelir, net kâr/katkı marjı, kilometre başı kâr, eksik maliyet kalemleri ve kapsam oranı.
- Çoklu para birimi durumunda dönüşümler yalnızca geçerli tarih ve kaynaklı kur (`Exchange`) ile yapılır; kur yoksa sessiz dönüşüm yapılmaz.

## 13. Algoritma Karmaşıklığı Analizi

- Her yeni eşleştirme/optimizasyon algoritması için zaman ve bellek karmaşıklığı Big-O cinsinden belgelenmelidir (ör. `O(L · V · log V)` veya ön filtreleme sonrası `O(L · k)`).
- N+1 veritabanı sorgusu yasaktır: aday yükler, araçlar, treylerler, sürücüler, açık sefer zaman pencereleri ve ilgili CPIE profilleri toplu (batch) veya mekansal indeksli (PostGIS GiST) sorgularla tek geçişte çekilmelidir.
- Büyük filolarda (`1000+` araç, `5000+` yük) önce veritabanı/indeks düzeyinde kaba eleme (bölge, araç sınıfı, kapasite, aktif durum), ardından bellek içi kesin skorlama uygulanmalıdır.

## 14. Performans Benchmark'ları ve Kalıcı Ölçek Politikası

- Saf eşleştirme/CPIE/routing fonksiyonları için kontrollü `100` ve `1.000` ilanlık sentetik benchmark senaryoları (`scripts/benchmark-routing.cjs` varsayılan `1k_CONTROLLED` modu), önbellek hit/miss, bütçe sınırı, timeout ve `429` retry kurtarma fonksiyonel doğrulaması çalıştırılmalıdır.
- **Kalıcı benchmark kararı (`DEFERRED_LOCAL_BENCHMARK`):** `10.000` ve `50.000` ilanlık benchmark'lar, uzun süreli stres testleri ve yüksek eşzamanlılık yük testleri ayrıca açıkça talimat verilmedikçe sprint akışlarında çalıştırılmaz; mevcut scriptler (`scripts/benchmark-routing.cjs --scale=50k`, `scripts/benchmark-matching.cjs`) silinmeden yerel bağımsız doğrulama için korunur. Kullanım limiti öncelikli olarak özellik geliştirme, algoritma doğruluğu, güvenlik ve hata düzeltmeleri için ayrılır.
- Ölçülmemiş performans sonuçları asla üretilmez ve test/fixture sağlayıcısı gecikmesi canlı ticari sağlayıcı performansı gibi sunulmaz.

## 15. Sınır Durumları

Her algoritma tasarımında aşağıdaki sınır durumları açıkça test edilmelidir:
- Boş aday havuzu (0 araç, 0 yük veya tüm adayların zorunlu koşullardan elenmesi).
- Sıfır mesafe (`loadedKm = 0` veya `emptyKm = 0`), sıfır bekleme, sıfır ağırlık.
- Tam sınırda kapasite (`payloadKg === maxPayloadKg`) ve tam bitişik zaman aralıkları (`[t0, t1)` ve `[t1, t2)` — çakışma yoktur).
- Eksik tüketim eğrisi, eksik kur, süresi dolmuş kaynak (`expiresOn < day`) ve `U` kanıt düzeyi.
- Çoklu para birimi ve yuvarlama sınırları (`ROUND_HALF_UP`).

## 16. Deterministik Test Senaryoları

- Bilinen girdilerle el ile doğrulanmış altın (golden) test senaryoları yazılmalıdır (ör. P02 sentetik referansı ve bilinen çakışma/eksik maliyet vakaları).
- Aynı girdinin art arda N kez çalıştırılmasında ve girdi dizi sırası karıştırıldığında (sıra bağımsızlığı veya açık tie-break) aynı sonucun üretildiği doğrulanmalıdır.
- Eşleştirme kararının yalnızca doğru adayı seçtiği değil, **elenen adaylar için doğru eleme nedenini** ürettiği de test edilmelidir.

## 17. Property-Based Test Yaklaşımı

Örnek tabanlı birim testlerine ek olarak şu değişmezler (invariants) property-based veya parametrik testlerle doğrulanmalıdır:
- **Zorunlu koşul değişmezi:** Zorunlu koşulu ihlal eden hiçbir aday öneri listesinde yer alamaz.
- **Monotonluk:** Diğer tüm değişkenler sabitken boş kilometrenin azalması (veya gelirin artması) adayın skorunu düşüremez.
- **Sınır aralığı:** Normalize edilmiş bileşen puanları her zaman `[0, 1]` aralığındadır; `NaN` veya `Infinity` oluşamaz.
- **Para birimi/Decimal tutarlılığı:** Toplam maliyet her zaman kalem tutarlarının toplamına eşittir.
- **İdempotans / Determinizm:** `match(input)` her çağrıda derinlemesine eşittir.

## 18. Veri İzolasyonu ve Finansal Gizlilik

- Bir organizasyona ait özel maliyet profilleri, sürücü/araç maliyet kalemleri, teklif eşikleri ve gerçekleşen kârlılık verileri **asla** başka bir organizasyonun eşleştirme çıktısına, hata mesajına veya sıralama gerekçesine sızdırılamaz.
- Açık pazaryeri eşleştirmesinde karşı tarafa yalnızca ilan/teklif kapsamındaki kamusal şartlar açılır; taşıyıcının iç CPIE hesabı ve filo maliyet yapısı şirket kapsamında (`X-Organization-Id` + üyelik/izin guard'ı) kalır.
- Test ve benchmark kayıtlarında gerçek müşteri verisi, kişisel bilgi veya gizli şirket finansı kullanılamaz; yalnızca kurgusal/sentetik veri üretilir.

## 19. Sprint 09.5 Zaman, Çevre, Rüzgâr ve Sürücü Süreleri Standartları

- **Segment ETA bazlı hava eşleşmesi:** Hava ve rüzgâr verisi aracın ilk kalkış saatine göre değil ilgili segmentin ortalama ETA'sına (`etaMidUtc`) göre eşleştirilir; 384 saat tahmin ufku dışında sahte meteorolojik veri üretilmez ve `quoteAsOfUtc` geçmiş simülasyonlarda gelecek verinin sızmasını engeller.
- **Vektör rüzgâr dönüşümü ve tonaj izolasyonu:** Segment ön yön açısı (`bearingDeg`) ile meteorolojik esiş yönü (`windFromDeg`) gerçek kosinüs projeksiyonuyla (`windSpeed * cos(bearing - windFromDeg)`) birleştirilir. Çevresel yakıt farkında her bacak yalnızca kendi yük kütlesini kullanır; eğim/rüzgâr/rölanti katsayıları kanıtlanmış telemetri kalibrasyonu yoksa `LOW` güven ve `UNVERIFIED_ENGINEERING_ESTIMATE` etiketiyle taşınır.
- **EU 561/2006 / AETR ve bekleme ayrımı:** Sürücünün geçmiş sürüş/dinlenme bilgisi bilinmiyorsa (`historyKnown: false`) sistem asla sıfır sürüş varsayıp `COMPLIANT_VERIFIED` üretemez (`SCENARIO_ESTIMATE_ONLY`). Bekleme süreleri (`BORDER`, `CUSTOMS`, `PORT`, vb.) yasal dinlenme yerine sayılmaz ve CPIE bekleme kaleminde zorunlu mola/dinlenmelerle çift sayılmaz.
- **Ülke toll geçiş rejimleri ve değişmez revizyonlar:** Romanya `>3.5t` için TollRo (`>= 2026-10-01`) ve Hollanda için Trucktoll (`>= 2026-07-01`) tarih bazlı çözümlenir; `PROVIDER_DOCUMENTED` yetenek hiçbir zaman `LIVE_VERIFIED` sayılmaz. Manuel toll düzeltmesi geçmiş `RouteSnapshot` satırını değiştirmez; yeni child revizyon açar.
- **Sınırlı yeniden hesaplama ve duyarlılık sınırları:** Birleşik döngü varsayılan `maxIterations = 3` ve `<10 dk` ETA yakınsama kriteriyle sınırlandırılır; gerçek kalibrasyon olmadan P10/P50/P90 olasılık yüzdesi üretilmez (`BASE`/`OPTIMISTIC`/`PESSIMISTIC` yalnızca etiketli duyarlılık senaryosudur).
