# Özellik durumu

| Envanter | Sprint 04 durumu |
|---|---|
| 104 · Çoklu kullanıcı ve rol yetkileri | Dört rol, davet, üyelik, kapsam ve rol değişiklikleri test edildi. Üretim işletim kontrolleri açık. |
| 105 · Şirket/şube yönetimi | Ayrı organizasyonlar ve şirket ayarları test edildi. Şube hiyerarşisi planlanıyor. |
| 106 · Departman bazlı erişim | Planlanıyor. Roller organizasyon kapsamındadır. |
| 114 · Audit log ve etkinlik geçmişi | Çekirdek hesap, ekip ve operasyon olayları sunucuda kaydediliyor. Etkinlik ekranı, dışa aktarım ve üretim saklama politikası planlanıyor. |

| Yetenek | Durum | Kanıt ve kapsam |
|---|---|---|
| Tanıtım ve ürün sayfaları | Görsel prototip | Sprint 04.5 ana sayfası, ürün önizlemesi ve coğrafi örnek bağlantılar |
| Duyarlı çalışma alanı gezinmesi ve tema | Demo ve özel çalışma alanı | Ortak sunum kabuğu ve tarayıcıda tema tercihi |
| İngilizce, Türkçe, Almanca gezinme | Ana sayfa ve çalışma alanında mevcut | Ortak arayüz ve bildirim türleri yerelleştirildi. Kurgusal kayıtların serbest metinleri örnek dilinde kalır |
| Operasyon özeti | Demo ve backend bağlı özel görünüm | Seferler, motorlu araçlar ve dorseler, yaklaşan yüklemeler. Yetkili kullanıcılarda finans özeti |
| Açık demo pazaryeri | Kurgusal simülasyon | Taşıyıcı ve gönderici deneyimi, ilan sihirbazı, filtre, teklif, karşı teklif, rezervasyon ve tarayıcı oturumunda sıfırlama |
| Demo filo, sürücü, yük, sefer ve planlama | Kurgusal simülasyon | Ortak operasyon ekranları ve taban atama kontrolleri |
| Özel organizasyon yük kaydı | Backend bağlı, test edildi | İlan taslağı oluşturma, okuma, düzenleme ve arşivleme. Gerçek PostgreSQL, tenant ve tarayıcı testleri |
| Özel yük arama ve filtreleme | Backend bağlı, test edildi | Şehir/yük araması, ülke ve durum filtreleri, güvenli sıralama, sayfalama |
| Kimlik, organizasyon ve üyelik | Backend bağlı, test edildi | Kurgusal hesaplarla oturum açma/kapatma, dört rol ve şirket sınırı |
| Filo, sürücüler, sefer ve planlama | Backend bağlı, Sprint 05 | Özel çalışma alanında PostgreSQL kayıtları ve manuel durum geçişleri |
| Finans, CPIE, bildirim ve mesajlaşma | Demo ve backend bağlı özel görünüm | Demo, kurgusal kaynaklarla aynı CPIE çekirdeğini kullanır. Özel iletişim pilot şirket kapsamındadır |
| Rota motoru, GPS ve belgeler | Planlanıyor | İlgili demo sayfaları yol haritası durumu gösterir |
| Kayıt, doğrulama ve parola kurtarma | Backend bağlı, yerel test edildi | Depo dışındaki geliştirme posta kutusu. Üretim posta sağlayıcısı planlanıyor |
| Şirket kurulumu, ekip daveti ve roller | Backend bağlı, test edildi | Çoklu şirket, ayarlar ve doğrulanmış davet. Ticari doğrulama, departman, şube ve Owner devri planlanıyor |
| Profil, parola değiştirme ve aktif oturumlar | Backend bağlı, test edildi | Hesap güvenliği ekranı ve diğer oturumları iptal etme |
| Şirketler arası pazaryeri, teklifler ve iletişim | Pilot kapsam | Özel API’de faaliyet tipi, rol ve taraf kapsamı uygulanır |
| Akıllı eşleştirme ve dönüş yükleri | Pilot / Sprint 08 | Deterministik üç durumlu uygunluk (`ELIGIBLE`/`CONDITIONAL`/`INELIGIBLE`), `@freightos/cpie` ekonomik sıralama, dönüş yükü ek katkı analizi ve kaynak zaman çizelgesi (Gantt). Gerçek kamyon rotası (Sprint 09), çoklu yük birleştirme optimizasyonu (sözleşme taslağı) ve ödeme planlı. |

Envanterdeki **1 ve 2** numaralı özellikler özel organizasyon akışında kısmen doğrulandı. İlan yayını, ekipman ayrıntıları, gelişmiş filtreler ve şirketler arası erişim envanter kapsamının kalan parçalarıdır. Envanter **10** için tarayıcı demosu ve özel kayıt arşivleme mevcut. Tekliften teslimata taşıma durum zinciri planlanıyor. Tamamlanan envanter özelliği ve üretim statüsü ataması yok.

## Sprint 05 envanter kapsamı

| Envanter | Sprint 05 kapsamı |
|---|---|
| 34 · Araç kayıtları | Şirket kapsamlı CRUD akışı arşivleme, çekici ve treyler ayrımı, plaka normalizasyonu ve API doğrulamasıyla uygulandı. |
| 38 · Kilometre takibi | Başlangıç, artış, gerekçeli düzeltme ve sefer kilometresi geçmişte saklanıyor. GPS kaynağı planlanıyor. |
| 42 · Sürücü-araç ataması | Tek yüklü özel seferde araç ve sürücü ataması, zamansal çakışma ve eşzamanlılık koruması mevcut. |
| 43 · Araç müsaitlik takvimi | Günlük ve haftalık sefer takvimi, fiili durum ile bakım ve hizmet dışı kaydı. Tarihli bakım blokları planlanıyor. |
| 44 · Filo kapasite yönetimi | Kısmi. Müsait rijit kamyon ve hafif ticari araçların bilinen yük kapasitesi özetlenir. Çekici-treyler birleşiminin kapasitesi atamada kontrol edilir. |
| 18, 97 · Müsaitlik | Kısmi. Kayıtlı durum ve sefer penceresi denetlenir. Vardiyalar, sürüş süresi ve pazaryeri akışları planlanıyor. |
| 50 · Operasyon durumları | Kısmi. Yetkili şirket kullanıcısı manuel durum geçişi yapabilir. Sürücü uygulaması ve telemetri planlanıyor. |
| 96 · Sürücü bilgileri | Kısmi. Ehliyet sınıfı ve geçerlilik günü saklanır. Belge dosyaları ve deneyim doğrulaması planlanıyor. |
| 35–37, 39–41, 45 | Belgeler, bakım/servis takvimi, hatırlatmalar, tüketim, finans, performans raporları ve arıza geçmişi planlanıyor. |

## Sprint 06 · Finans envanteri

| Envanter | Sprint 06 kapsamı |
|---|---|
| 68, 69, 78 | Özel sefer için gelir/gider defteri, mutabakat ve tahmin–gerçekleşen karşılaştırması. |
| 70 | Tahminde maliyet/km. Mutabakatlı, fiilî mesafesi kullanılabilir seferlerde para birimine göre ağırlıklı maliyet/km özeti. |
| 71–73 | Ayrı yakıt, sürücü ve geçiş maliyetleri. Tüketim profili ve izlenebilir manuel fiyatlar. Telemetri ve otomatik toll planlanıyor. |
| 74–77, 79–81 | Fatura referansı, tahsilat durumu, risk senaryosu ve kârlılık temeli kısmi. Fatura sistemi, ödeme, gecikme uyarısı, nakit akışı, dönemsel araç/filo analizi ve OCR planlanıyor. |

## Sprint 06.5 · Araç kataloğu

34, 39, 44 ve 68–73 kapsamlarında araç kaydına isteğe bağlı kaynaklı varyant, belgeyle doğrulanan teknik alanlar, ayrı tüketim eğrisi ve sefer maliyeti kapsam denetimi eklendi. Dizel için katalogdan CPIE teklifi doğrulandı. Başlangıç kataloğunda dört çekici, bir dorse, beş düşük güvenli araştırma eğrisi ve yedi kaynaklı gözlem bulunur. Geniş EEA ham veri aktarımı, diğer enerji türleriyle maliyet ve telemetri kalibrasyonu planlı.

## Sprint 07 pilot pazaryeri

| Alan | Durum ve sınır |
|---|---|
| İlan ve filtreler | PostgreSQL üzerinde geliştirilmiş. Özel yükü ilana dönüştürme ve yayımlama ayrı kullanıcı işlemleridir. Bir para birimi seçildiğinde fiyatla filtreleme ve sıralama yapılır. |
| Kapalı teklif ve rezervasyon | Şirket başına tek teklif, değişmez revizyonlar, iki taraflı onay ve etkin rezervasyon benzersizliği. Gerçek zamanlı açık artırma planlandı. |
| CPIE | İlanla ilişkili tahmin taşıyıcıya özeldir. Kullanıcı tahmini mesafe ve gider girebilir. Otomatik rota ve ücret verisi planlandı. |
| Operasyon ve finans | Onaylanan iş taşıyıcıda özel yük açar. Mevcut sefer ve mutabakat akışları kullanılır. Ortak taşıma durumu ve anlaşılmış navlun paylaşılır. |
| Doğrudan talep, mesaj, bildirim, şablon | Pilot kapsamı. Şablondan yeni taslak için yeni tarihler zorunludur. Zamanlanmış yayın ve harici bildirim planlandı. |
| Ticari erişim | Pilot varsayılan kapalıdır. Canlı ticari açılış ve tam şirket doğrulaması planlandı. |

Aşama ve kabul kanıtları için [Sprint 07 raporuna](SPRINT_07_REPORT.md) bakın.

## Sprint 08 akıllı eşleştirme ve dönüş yükleri

| Envanter / Alan | Sprint 08 kapsamı |
|---|---|
| 13–21 · Akıllı yük-araç eşleştirme | Araç tipi, çekici-dorse kombinasyonu, ağırlık/hacim/palet, ekipman, sıcaklık, ADR, müsaitlik, yarı açık `[yükleme, teslimat)` çakışması, acil yük ve alternatif filo önerileri deterministik kurallarla doğrulandı. |
| 22 · Aynı rota çoklu yük birleştirme | Yalnızca mimari veri sözleşmesi (`consolidationContractSchema`, `PLANNED_ARCHITECTURAL_ONLY`) tanımlandı; çok duraklı routing/optimizasyon Sprint 09+ sonrasına bırakıldı. |
| 24–25 · Dönüş yükü ve boş km | Sefer varış noktası ve beklenen müsaitlik sonrası dönüş koridoru araması ve `@freightos/cpie` ile çifte gider sayımsız `IncrementalProfit` hesabı uygulandı. Düz çizgi mesafesi `STRAIGHT_LINE_APPROXIMATE` olarak etiketlenir ve kesin yol/CPIE sürüş mesafesi sayılmaz. |
| Planlama Gantt | Günlük/haftalık görünümde Motorlu Araç, Dorse ve Sürücü bazlı kaynak zaman çizelgesi eklendi; sefer atama motoru değiştirilmedi. |

Ayrıntılar için [Sprint 08 raporuna](SPRINT_08_REPORT.md) bakın.
