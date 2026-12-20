# Kratos Lead Engine

Kratos, FreightOS için bağımsız bir yerel kurumsal aday havuzudur. Scrapy kaynakları sırayla toplar. PostgreSQL kimlik, kaynak geçmişi ve ilerleme kaydını saklar. Streamlit paneli puan, filtre, kaynak ayrıntısı ve CSV/XLSX indirme sağlar. Crawl4AI kurumsal HTML'den kurallı çıkarım yapar. Playwright tercihe bağlı olarak HTML'yi çevrimdışı tarayıcı DOM'una dönüştürür.

## Yerel kurulum

Python 3.11 ve Docker gerekir. Komutları `apps/kratos` altından çalıştırın. Windows'ta `.venv/bin/python` yerine `.venv/Scripts/python.exe` kullanın.

```sh
python -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python local.py setup
.venv/bin/python local.py kratos collect --target 50
.venv/bin/python local.py kratos status
.venv/bin/python local.py kratos collect --target 1500
.venv/bin/python local.py dashboard
```

Panel [127.0.0.1:8501](http://127.0.0.1:8501) adresinde açılır. Yerel PostgreSQL portu 55492'dir. `local.py setup` gerekirse ücretsiz PostgreSQL imajını indirir ve ayrı bir Docker birimi kullanır. Panel kullanıcısı yalnız panel görünümünü okuyabilir. Bağlantı bilgileri ve dışa aktarımlar `.local/` altında kalır. Bu dizine ve Docker birimine erişimi yerel işletim sistemi kullanıcı izinleriyle sınırlayın. Panelin loopback bağlamasını koruyun.

## Kayıtlar ve güncelleme

| İşlem | Komut |
| --- | --- |
| Yaşı en büyük sicil kayıtlarını tekrar kontrol et | `local.py kratos refresh --limit 50` |
| İtirazı veya rızanın geri alınmasını uygula | `local.py kratos exclude fr:<siren>` veya `local.py kratos exclude driver:<subject_id>` |
| 90 günlük saklama sınırını aşan gözlemleri temizle | `local.py kratos purge` |
| Kurumsal kayıtların iki dosyasını oluştur | `local.py kratos export --organizations-only` |

Komutları sanal ortamdaki Python ile çalıştırın. Toplama hedefi toplam kurumsal kayıt sayısıdır. 50 kayıtlık pilot doğrulandıktan sonra hedef 1.500'e çıkarılabilir. Sayfa ilerlemesi ile o sayfanın yazımları aynı işlemde saklanır. Yarım kalmış bir toplama aynı komutla sürer. Kayıt kaynağı başına SIREN üzerinden güncelleme yapılır. Daha eski kaynak sürümü yeni alanların üzerine yazmaz. Sicil araması sayfa tabanlıdır. En eski kayıtları değerlendiren `refresh` komutunu düzenli çalıştırın. Kaynak kesintisi sırasında son gözlem tutulur ve 90 günlük görünürlük sınırı uygulanır. Süresi dolan satırların fiziksel temizliği `purge` ile yapılır.

Üretici, gönderici, lojistik, filo ve içerik stüdyosu sınıfları kaynakta yer alan NAF Rev. 2 faaliyet kodlarına dayanır. Kooperatif sınıfı hukuki forma dayanır. Gönderici ve filo etiketleri ticari adaylığı belirtir. Araç sayısı, gerçek taşıma talebi ve iletişime hazır olma durumu ölçülmemiştir. Puan iş alanı uyumu, doğrulanabilir kayıt ve mevcut kanıtlara göre hesaplanır. Puan gerekçeleri panelde ve dosyalarda görünür. NAF 2025 geçişi öncesi sorgu filtreleri ve sınıflandırmalar [INSEE geçiş notlarına](https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret/) göre yeniden doğrulanmalıdır.

Sicil bağlayıcısı yalnız aktif ve tam yayımlanabilir kurumsal kayıtları kabul eder. Ticari yeniden kullanım itirazı alanı açıkça `false` olmalıdır. Kaynak çağrısı yönetici ve finans alanlarını istemez. İsim olarak tüzel kişi unvanı tutulur. Adres, hassas iletişim alanları ve kişisel profil toplama kapsamı dışındadır. Kaynağın en son güncellemesi ve Kratos kontrol tarihi panelden ve dışa aktarımdan görülebilir. Aynı anda tek toplama işlemi çalışabilir. Robots kuralları, tek istekli çalışma, en az bir saniye aralık, kaynak bekleme süresi ve erişim retleri uygulanır.

Kratos ileti göndermez. İtiraz veya rıza geri çekme talebi geldiğinde yerel kayıt ile birlikte önceki dışa aktarımları da güncelleyin. Açık verinin yeniden kullanım koşullarını ve planlanan iletişim kanalına ilişkin kuralları kendi kullanımınız için değerlendirin. [Etalab Açık Lisans 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2-0) · [CNIL yeniden kullanım rehberi](https://www.cnil.fr/fr/comment-reutiliser-les-donnees-diffusees) · [API sözleşmesi](https://recherche-entreprises.api.gouv.fr/docs/)

## Yetkili dernek, dizin ve şirket siteleri

Dizindeki `requirements-browser.txt` dosyası bu işlem için ayrı kurulabilir. Tarayıcı normalleştirmesi gerekiyorsa aynı ortamda `python -m playwright install chromium` çalıştırın. Sayfalar Scrapy üzerinden alınır. Playwright yerel HTML'yi ağ bağlantısı, JavaScript ve service worker olmadan işler. Crawl4AI yalnız CSS çıkarım stratejisini çalıştırır. Model çağrısı ve ücretli servis kullanılmaz.

Operatör her kaynak için otomatik ticari kullanım izninin dayanağını ve tarihini doğrulayarak Git dışındaki `.local/source.json` dosyasında kaydeder. Örnek şema kurgusal bir dizin içindir.

```json
{
  "identifier": "ornek-dernek",
  "kind": "association",
  "publisher": "Örnek Dernek",
  "terms_url": "https://example.org/data-license",
  "authorized_on": "2026-12-20",
  "updated_on": "2026-12-20",
  "commercial_automation_allowed": true,
  "urls": ["https://example.org/business-directory"],
  "delay": 2,
  "row_selector": ".organization",
  "siren_selector": ".siren",
  "website_selector": "a.company-website",
  "browser_dom": false
}
```

Kaynak türleri `directory`, `association` ve `company` değerlerini alır. Her manifest yalnız bir alan adını ve en fazla 10 açık HTTPS sayfasını kapsar. Koşulların doğrulanması operatöre aittir. `local.py kratos enrich-html .local/source.json` doğrulanmış bir sicil kaydıyla aynı SIREN'e sahip kurumsal web adresini ekler. ESS France listesinin incelenen dağıtım yolu robots kuralları uyarınca engellendi. Canlı veri seti Fransa işletme sicilinden oluşturuldu. [ESS France liste bilgisi](https://www.ess-france.org/fr/la-liste-des-entreprises-de-less) · [Dağıtım sunucusu robots.txt](https://static.data.gouv.fr/robots.txt)

## Sürücü rızası

`local.py kratos import-consent .local/consents.csv` uygulama sahibinin doğruladığı birinci taraf rıza kayıtlarını alır. Rıza kaydı, bu amaç için alınmış güncel bir rıza ve operatörün erişebildiği kanıt gerektirir. Sürücü toplama kanalı bu yerel dosyadır. Canlı kabul sırasında kullanılabilecek sürücü rızası bulunmuyordu.

```csv
subject_id,alias,country,status,purpose,consent_at,receipt,notice_version,notice_url
```

`subject_id` ve `receipt` tanımlayıcıları takma kimlik olmalıdır. `status` alanı `granted`, `purpose` alanı `kratos_prospecting`, `consent_at` saat dilimi içeren bir ISO 8601 zaman damgası olmalıdır. `notice_version` ve `notice_url` rıza anındaki bildirimi belirtir. Panel ve dışa aktarım rıza kanıt anahtarını içermez. Rıza 90 gün sonra görünümden çıkar. Bu süre Kratos'un yerel saklama politikasıdır.

## Doğrulama

`python -m unittest discover -s tests -v` ağsız denetimleri çalıştırır. `KRATOS_TEST_DSN` yalnız ayrı `kratos_test` veritabanını hedeflediğinde PostgreSQL testi çalışır. Önce o bağlantıyla `python -m kratos init-db` uygulayın. `KRATOS_TEST_BROWSER=1` ve kurulu Chromium ile çevrimdışı HTML testi de çalışır. Gerçek adaylar, kaynak manifestleri, rıza dosyaları ve dışa aktarımlar Git ve CI dışında kalır.
