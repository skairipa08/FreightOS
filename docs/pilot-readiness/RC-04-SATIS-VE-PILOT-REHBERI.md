# FreightOS RC-04 · Satış, Müşteri Başlangıç ve Pilot Operasyon Rehberi (TR)

- **Tarih:** 20 Aralık 2026
- **Kapsam:** Sentetik verilerle demo kataloğu, Türkçe başlangıç rehberleri, görüşme/geri bildirim şablonları ve destek çalışma kitabı.
- **Güvenlik / Gizlilik Notu:** Gerçek müşteri verisi, parola veya token içermez. Hiçbir müşteriye otomatik iletişim gönderilmez. Ticari ve hukuki yayın kapıları **NO-GO / KAPALI** durumdadır.

## 1. Mevcut Demo Video Çıktıları ve Yeniden Kullanılabilir Betikler

Tamamlanmış videolar yeniden üretilmemiş, mevcut paket (`D:\FreightOS-demo-videos\demo-videos\`, taban `e911205`) envantere alınmıştır. Büyük medya çıktıları (`.mp4`, `.zip`, `.webm`) Git deposuna eklenmez.

| Dosya | Boyut | İçerik | RC-04 Güncelleme İhtiyacı |
| --- | ---: | --- | --- |
| `01-solo-tasiyici-ve-surucu-demosu.mp4` | 19,1 MB | Solo taşıyıcı & mobil sürücü portalı (390×844) | Yalnız gerçek `Netgsm` SMS / canlı `HERE` aktifleşince yeniden çekim önerilir |
| `02-filo-sahibi-ve-nakliyat-sirketi-demosu.mp4` | 24,1 MB | Filo sahibi, dağıtıcı, muhasebe, alacaklar ve uyum uyarıları | Yalnız admin operasyon/yayın kapısı sahnesi istenirse ek klip |
| `03-gonderici-ve-is-veren-demosu.mp4` | 12,3 MB | Gönderici ilan, şablon ve teklif karşılaştırma | Güncelleme gerekmez (PR-07/RC-04 akışı uyumlu) |
| `freightos-satis-fragmani.mp4` | 3,6 MB | 60–90 sn satış fragmanı | Güncelleme gerekmez |
| `scripts/` | — | `demo-env.cjs`, `seed-demo.cjs`, `enrich-demo.cjs`, `record-demos.mjs`, `compose-videos.py`, `generate-voicebox-narration.py` | Tekrar kullanılabilir; parolasız yerel `.env` ile çalışır |
| `demo_video_generator/docs/media/freightos-demo.webm` | 15,1 MB | Önceki genel ürün tanıtım kaydı | Arşiv referansı |

## 2. Sentetik Demo Hesapları ve Tekrar Üretilebilir Senaryolar

Tüm kayıtlar kurgusaldır (`D:\FreightOS-demo-videos\demo-videos\scripts\seed-demo.cjs`). Parolalar Git dışında yerel ortamda tutulur:

1. **Solo Taşıyıcı — Kaya Bireysel Nakliyat (Demo):** Murat Kaya (`34 FOS 101` + `34 TRL 101`), Bursa → İstanbul ana hat, dönüş yükü teklifi ve şifresiz süreli mobil sürücü bağlantısı.
2. **Filo Sahibi — Anadolu Ekspres Lojistik A.Ş. (Demo):** Ahmet Yılmaz (`OWNER`), Selin Arslan (`DISPATCHER`), Hakan Öztürk (`ACCOUNTANT`); 3 çekici + 3 treyler (`34 ANL 201`, `06 ANL 202`, `16 ANL 203`), 3 sürücü (1 ehliyet vade uyarısı), yakıt/geçiş/bekleme/bakım giderleri, kısmi tahsilat ve 2 uyum uyarısı.
3. **Gönderici — Marmara Otomotiv Parça San. A.Ş. (Demo):** Zeynep Demir; Bursa OSB → İstanbul Hadımköy (18,4 t) ve İstanbul Tuzla → Bursa İnegöl dönüş ilanı, tekrar kullanılabilir ilan şablonu ve 2 teklif karşılaştırması.

**Pilot Koridoru (Korunan Kapsam):** Marmara — İstanbul (Tuzla / Hadımköy / Gebze) ↔ Kocaeli ↔ Bursa (OSB / İnegöl). Canlı HGS/köprü tarifesi doğrulanana kadar gösterilen rotalar "kamyon navigasyonu" olarak sunulmaz.

## 3. Türkçe Müşteri Başlangıç Rehberleri

### A. Solo Taşıyıcı (1 Motorlu Araç)
1. **Davet ve Kayıt:** `/pilot-baslangic` üzerinden davetli e-posta ile giriş yapın; e-posta doğrulamasını tamamlayın.
2. **Araç & Evrak Tanımı:** Tek çekici/rijit aracınızı ve treylerinizi (varsa) ekleyin. Plaka, azami yüklü ağırlık, aks sayısı ve yükseklik değerlerini ruhsattan doğrulayın.
3. **İlk Sefer ve Masraf:** Yükleme–boşaltma şehirlerini girin, sefer kaydını açın ve yakıt/otoyol/bekleme kalemlerini ekleyin.
4. **Sürücü Bağlantısı:** `/driver/[token]` bağlantısını üretin (süreli, şifresiz ve finansal verilerden yalıtılmış). Sürücü varış, yükleme ve teslimat fotoğrafını yükleyebilir.
5. **Solo Kampanya Notu:** Lansman sonrası ilk 12 ay içinde uygun doğrulamayı tamamlayan tek araçlı taşıyıcılar **365 gün ücretsiz** (mevcut onaylı fiyat: ₺499/ay KDV hariç) kullanır; kart bilgisi ve otomatik yenileme yoktur.

### B. Filo Sahibi / Nakliyat Şirketi
1. **Ekip ve Roller:** `OWNER`, `DISPATCHER` (operasyon/atama) ve `ACCOUNTANT` (alacaklar/kısmi tahsilat/uyum) rollerini davet edin; en az iki yönetici için MFA açın.
2. **Excel Aktarımı (Güvenli):** Araç ve sürücü şablonlarını Güven Merkezi → Veri Aktarımı sekmesinden indirin. `FINANCE` aktarımı **doğrulanmış Sefer Referansı** gerektirir; `TRIPS` aktarımı eşleştirme güvenliği gereği önizleme aşamasında tutulur.
3. **CPIE & Gerçekleşen Kâr:** Teklif aşamasında tahmini maliyeti kilitleyin; sefer tamamlandığında PR-04 mutabakatından faaliyet kârını ve bekleme sürelerini çifte sayım olmadan karşılaştırın.
4. **Alacak ve Uyum Takibi:** Faturaları ve kısmi/dövizli tahsilatları (`kur`, `kur tarihi`, `kaynak`) kaydedin; ehliyet ve belge vade uyarılarını haftalık kontrol edin.

### C. Gönderici / İş Veren
1. **İlk İlan / Şablon:** Yük ağırlığı, ekipman türü, yükleme/teslim penceresi ve özel koşulları girin. Düzenli sevkiyatları **ilan şablonu** olarak kaydedin.
2. **Teklif Karşılaştırma:** Kapalı teklifler arasından teslimat koşulları ve uygunluk durumuna göre seçim yapın. Ücretsiz planda aylık **5 ilan** hakkı vardır (ilave kapasite planları: Starter ₺2.000, Pro ₺4.000, Business ₺7.500, Corporate ₺12.500 — KDV hariç).
3. **Belge ve KVKK:** Yalnız yetkili taraflarla paylaşılan redakte takip ve belge bağlantılarını kullanın; kişisel veri içeren fazladan evrak yüklemeyin.

## 4. Müşteri Görüşme Formu ve Pilot Geri Bildirim Şablonu

**Görüşme Başlıkları (20–30 dk, yazılı izinli):**
- Şirket tipi (`Solo` / `Filo` / `Gönderici`) ve aktif araç / aylık sefer hacmi
- Mevcut iş akışı (Excel, WhatsApp, telefon, muhasebe yazılımı) ve en büyük 3 zaman kaybı
- Marmara koridorunda geçiş/HGS, bekleme süresi ve boş dönüş maliyeti takibinde yaşanan zorluklar
- Sürücüye şifresiz mobil bağlantı gönderme konusunda saha bariyerleri (cihaz, internet, alışkanlık)
- Fiyatlandırma ve Güven beklentisi (ödeme vadesi, faturalama, veri taşınabilirliği)

**Pilot Geri Bildirim Şablonu** (Güven Merkezi → Talepler → `PILOT_FEEDBACK`):
- **İşlem adımı:** (ör. `Sürücü Portalı → POD Fotoğraf Yükleme`)
- **Beklenen sonuç:**
- **Gözlenen sonuç:**
- **Önem derecesi:** `Kritik (iş durdu)` / `Yüksek` / `Orta` / `Öneri`
- **İstek kimliği / Ekran genişliği (varsa):** (parola/kişisel veri yazmayın)

## 5. Pilot Onboarding Kontrol Listesi

- [ ] Katılımcı şirketin yazılı pilot katılım ve gizlilik onayı alındı
- [ ] Hukuki belge sürümleri onaylı ve `LEGAL_APPROVAL_*` bayrakları kapsamla uyumlu
- [ ] Gerçek veya kurgusal veri ayrımı teyit edildi (yetkisiz üretim verisi yok)
- [ ] `PILOT_OWNER_EMAILS` davet listesine sahip e-postası eklendi
- [ ] MFA (yönetici hesaplar) etkinleştirildi
- [ ] Zararlı yazılım tarayıcı (`CLAMAV_DAEMON`) ve özel belge deposu sağlık testi geçti
- [ ] İlk 3 örnek sefer / şablon / sürücü bağlantısı birlikte denendi
- [ ] Destek sorumlusu ve geri bildirim kanalı (`PILOT_FEEDBACK`) paylaşıldı

## 6. Destek Çalışma Kitabı (Support Runbook)

| Olay / Belirti | Öncelik | İlk Kontrol ve Müdahale |
| --- | --- | --- |
| API `/api/v1/health` veya `/api/v1/ready` HTTP 503 | **P1** | `database` sağlığını, bağlantı havuzunu ve son dağıtım sürümünü kontrol edin; gerekirse önceki imaj etiketine geri alın (`rollback`). |
| Belge yüklemeleri `SCAN_UNAVAILABLE` / karantina | **P1** | `clamav` (`clamd:3310`) durumunu ve `freshclam` imza disk alanını kontrol edin. **Fail-closed kuralını kapatmayın** (`DOCUMENTS_ALLOW_UNSCANNED_RELEASE=false`). |
| Sürücü bağlantısı yanlış kişiye gönderildi | **P1** | İlgili sefer → Sürücü Bağlantıları → **İptal et (Revoke)** işlemini hemen uygulayın (`sessionHash` sıfırlanır). Audit log kaydını inceleyin. |
| SMS `BLOCKED_PROVIDER` veya `FAILED` | **P2** | `SMS_PROVIDER` (`NETGSM`/`TWILIO`), onaylı başlık ve bakiye/kota uyarısını kontrol edin; `idempotencyKey` sayesinde kör tekrar gönderim yapmayın. |
| Yedek uyarısı (`FreightOSBackupStale` > 26 saat) | **P2** | Yedek disk alanını, `backup-postgres.sh` günlüğünü ve `/backups/freightos_backup.prom` zaman damgasını doğrulayın; `restore-drill.sh` ile örnek geri yükleme yapın. |
| `FINANCE` Excel içe aktarma `TRIP_NOT_FOUND` | **P3** | Referans numarasının ilgili kuruluşa ait ve birebir eşleştiğini doğrulayın; kısmi/eşleşmesiz finans kaydı zorlamayın. |
