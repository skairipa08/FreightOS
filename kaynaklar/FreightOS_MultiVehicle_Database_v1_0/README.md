# Ticari araç veri sözlüğü · 1.0 · 13.12.2026

`database.json` ana tablodur. records.source → sources.key, variantKey → VARIANT.key, profile → CURVE.key. Kaynak başlığı scope, yayım tarihi biliniyorsa version, erişim retrievedOn, bölüm sourceRef, koşullar conditions. Üreticinin bölge kodu market. Eksik veya null ölçü bilinmiyor. Üretim yılı föy tarihinden türetilmez. Ölçü birimleri alan eklerindedir. kg yük ve brüt kütle ayrı tutulur. batteryNominalKwh yayımlanan kapasitedir, kullanılabilir kapasite belirsizdir. Kurallar için rules.json yalnızca inceleme dizinidir.

| JSON görünümü | Kapsam | Kullanım |
|---|---:|---|
|vehicle_families|129 U|Aday isimler. Seri, sürüm, eş ad ve pazar payı doğrulanmadı.|
|vehicle_variants / body_configurations|35 A|Üretici verisi bulunan alanlar. Dönüşüm ve ruhsat ayrıca gerekir.|
|energy_observations|6 A, 7 B, 16 U|WLTP alt/üst sınır, yayımlanmış test/simülasyon, karantina|
|consumption_profiles / consumption_points|5 C / 30|CPIE v0.2 uzun yol senaryosu. fraction = yük / 25000 kg.|
|class_ranges|8 C|Sınıf aralığı, araç eğrisi olarak kullanılamaz.|

Hafif ticari için doğrulanmış yüklü tüketim eğrisi yoktur. 7,5 ve 18 t sınıflarında seçili şasi değerleri eklendi. 12 ve 26 t için kullanılabilir yük verisi eksiktir. chassisPayloadKg şasiye eklenebilecek toplam kütledir. maxBodyLengthMm azami üstyapı uzunluğudur. technicalGrossKg ve declaredLegalKg föyün teknik ve yasal sütunlarıdır. Bu dört alan operasyonel yük kapasitesine kopyalanmaz. FUSO 7C18e M nominal kapasitesinin tablo ve açıklama değerleri çeliştiği için ikisi de kullanılmaz. Toyota Hilux 4×4 MHEV ve Proace City Cargo için toplam beş donanım ve beş tüketim gözlemi vardır. VAN sistemin hafif ticari araç grubudur. bodyKind PICKUP açık kasa, PANEL kapalı bölümdür. runningOrderKg yürür kütle, declaredCapacityExDriverKg sürücü hariç istiap beyanıdır. bayWidthMm kasa genişliği, brakedTowKg ve unbrakedTowKg frenli ve frensiz çekme üst sınırıdır. Bu kütleler şirketin tartı veya ruhsat alanlarına kopyalanmaz. Hibrit motor etiketi powertrainLabel alanındadır. Gözlemde DIESEL tüketilen sıvıyı belirtir, hibrite dizel profil yetkisi vermez. Gaz, hibrit ve özel üstyapılar için kapsam sınırlıdır. Aynı platformu paylaşan araçlar birbirinin ölçülerini devralmaz. Kaynak belgeler kopyalanmadı. Eski ağır vasıta kümesi Sprint 06.5 kayıtlarından taşındı.

Kök dizinde pnpm exec turbo build --filter=api... ardından node apps/api/dist/catalog-cli.js check-seed çalıştırın. İzole DATABASE_URL ile pnpm --filter api db:migrate ve node apps/api/dist/catalog-cli.js seed uygulayın. [İçe aktarıcı](../../apps/api/src/catalog-starter.ts) kaynak başına SHA-256 ve işlem kullanır. Aynı dosya atlanır. Hatalı sürümü düzeltmek için önceki sürümü koruyun, yeni kaynak revizyonu ekleyin, görünümleri ana tablodan yenileyin ve doğrulayın. Şirket alanları güncellenmez.

## Kapsam denetimi

Bu dizinde `python validate.py` birleşimleri, tekil anahtarları, nokta sırasını, dışa aktarılan tabloları ve [kapsam kaydını](coverage.json) karşılaştırır. SHA-256 girdisi sıralı anahtarlı, boşluksuz UTF-8 JSON'dur. Kaynak değişiklikleri incelendikten sonra `python validate.py --write` ile yeni kaydı üretin. UNKNOWN alanları için belge tarihi veya üretici ülkesi ikame edilmez. A yalnız ilgili hücreyi kapsar. B gözlemleri test koşullarından bağımsız varsayılan değildir. C mühendislik senaryosudur. U isim araştırması veya karantina içindir. Tablo denetimi bağımsız kaynak doğrulamasının yerini tutmaz.
