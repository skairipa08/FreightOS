# Kratos Lead Engine

Kratos, FreightOS için yerel bir Türkiye aday havuzudur. Mevcut PostgreSQL, Scrapy ve Streamlit akışıyla doğrulanmış kurumsal iletişim bilgilerini saklar, arar ve dışa aktarır.

## Kurulum ve toplama

Python 3.11 ve Docker gerekir. Komutları `apps/kratos` altında, sanal ortamın Python çalıştırıcısıyla kullanın.

```sh
python -m pip install -r requirements.txt
python local.py setup
python local.py kratos collect --target 20 --reviewed .local/pilot-tr.json
python local.py kratos export --organizations-only
python local.py dashboard
```

Panel [127.0.0.1:8501](http://127.0.0.1:8501) adresinde açılır. PostgreSQL 55492 portuna yalnız loopback üzerinden bağlanır. Eski kurulum ilk geçişte `kratos_legacy_archive` şemasına alınır. Panel rolü bu şemaya erişemez. Eski CSV ve XLSX, `.local/archive/kratos-legacy/` altında saklanır. Güncel dışa aktarımlar `.local/exports/` altındadır.

Pilot dosyasında tam 20 benzersiz işletme olmalıdır. Hatalı veya yinelenen pilot satırı bütün işlemi geri alır. Pilot doğrulanmadan 1.000 hedefine toplama başlatılamaz. Kayıtlar Bursa, Kocaeli, İstanbul, Sakarya ve Düzce sırasıyla önceliklendirilir. Geçerli masa telefonu, santral veya kurumsal birim e-postası zorunludur. Bağlantılar ve sektör bilgisi kaynağın yayımladığı değerleri yansıtır. Telefon araması ve e-posta teslimatı doğrulamanın parçası değildir.

`--reviewed` şirketlerin yayımladığı iletişim sayfalarından doğrulanan yerel JSON dizisini alır. Her nesne `name`, `country`, `city`, `activity`, `segment`, `source_url` ve `verified_on` alanlarını içerir. Kurumsal iletişim için `phone` veya `email` gereklidir. `website`, `social` ve ek kanıt için `reference_url` isteğe bağlıdır. İçerik üreticileri için kurumsal profil zorunludur. Segment kodları `manufacturer`, `shipper`, `exporter`, `logistics`, `fleet`, `cooperative`, `warehouse`, `creator` olarak kullanılır. Şirket unvanından tekilleştirme kimliği üretilir. Ayrıca ortak telefon, e-posta, web alan adı veya sosyal profil taşıyan olası tekrarlar elenir.

## Yetkili yayıncılar

Yayıncının sunduğu toplu Excel, CSV veya PDF yayını kullanıldığında duyuru veya indirme sayfasını kaynak kanıtıyla birlikte kaydedin. Dernek ve OSB listelerindeki tüzel kişilere ait santral ve birim adresleri kullanılabilir. Kişisel numaralar, çalışan posta kutuları, sicil numaraları ve finans alanları aday dosyasına aktarılmaz. Kurumun kendi sitesinden adres, sektör veya iletişim doğrulanabilir. Örnek yayıncılar [UTİKAD](https://www.utikad.org.tr/UTIKAD-Uye-Listesi), [Bursa OSB](https://www.bosb.org.tr/bosb-firma-0-uye_firmalar.html) ve [Sakarya 1. OSB](https://sosb.org.tr/Firmalar.aspx?sayfa=4) gibi kendi firma listelerini yayımlayan kuruluşlardır.

```sh
python local.py kratos collect --target 1000 --published .local/yayinlar-tr.json
python local.py kratos status
python local.py kratos export --organizations-only
```

Yayıncı dosyası `identifier`, `publisher`, `download_page`, `verified_on` ve `rows` alanlarını içeren bir JSON dizisidir. `rows` içindeki nesneler pilot alanlarını kullanır ve tarih yerine yayıncı grubunun doğrulama tarihini alır. Kaynak URL'si yayıncının alan adında olmalıdır. Sadece Türkiye kanıtı bulunan satırlar `TR` olarak yazılır. Yinelenen ve geçersiz satır sayıları komut sonucunda görünür. Hedefin altında kalınırsa kabul edilen geçerli kayıtlar saklanır ve toplama komutu 1 ile çıkar.

Doğrudan HTML taraması veya ücretsiz açık API için `collect --target 1000 --manifest .local/kaynak-tr.json` kullanılır. Otomatik kullanıma izin veren yayıncı ve koşul bağlantısı, kontrol tarihi, `country: "TR"`, `commercial_automation_allowed: true`, `kind`, `format`, `urls`, `delay`, `identifier`, `row_selector` ve `fields` manifestte kayıtlı olmalıdır. HTML'de `fields` CSS seçicilerini, JSON'da kaynak alan adlarını belirtir. JSON için `row_selector` dizinin üst anahtarı veya kök dizi için `.` olur. Şehri, sektörü ve segmenti yalnız aynı kapsamda olduklarını kaynak doğruluyorsa sabit manifest alanı olarak tanımlayın. HTML çıkarımı için `requirements-browser.txt` kullanılabilir. İsteğe bağlı Playwright normalleştirmesi ağ bağlantısı olmadan çalışır. Scrapy robots kurallarını, istek aralığını, aynı kaynak alanını ve sunucunun bildirdiği bekleme süresini uygular.

## Rıza, itiraz ve saklama

Açık rızalı sürücü yalnız uygulama sahibinin doğruladığı birinci taraf CSV ile eklenir.

```csv
subject_id,alias,country,status,purpose,consent_at,receipt,notice_version,notice_url,city,business_relay_url,business_relay_verified
```

`local.py kratos import-consent .local/consents.csv` komutu `granted` statüsünü, `kratos_prospecting` amacını ve 90 gün içinde verilmiş saat dilimli rıza kaydını bekler. İletişim bağlantısı birinci tarafın doğruladığı iş amaçlı bir bağlantı olmalı ve bildirimle aynı alan adını kullanmalıdır. `business_relay_verified` değeri `true` olmalıdır. Takma kimlik ve rıza makbuzu panelde ve dosyalarda gösterilmez.

İtiraz veya rıza çekme için `local.py kratos exclude <kayıt-kodu>` kullanın ve önceki dışa aktarımları güncelleyin. `local.py kratos purge` 90 günlük saklama sınırını aşan gözlemleri temizler. Kratos dışarıya ileti göndermez. Rıza dosyaları, kaynak verileri, bağlantı ayarları ve aday çıktıları Git dışındaki `.local/` dizininde kalır.

## Doğrulama

`python -m unittest discover -s tests -v` çevrimdışı kontrolleri çalıştırır. PostgreSQL senaryosu yalnız `KRATOS_TEST_DSN` ayrı `kratos_test` veritabanını hedeflediğinde çalışır. Tarayıcı senaryosu için `KRATOS_TEST_BROWSER=1` ve yerel Chromium gerekir. XLSX çıktısında her kategori ayrı sekmedir ve her kaydın kaynağı satırda yer alır.
