# Özellik durumu

| Yetenek | Durum | Kanıt ve kapsam |
|---|---|---|
| Tanıtım ve ürün sayfaları | Görsel prototip | Sprint 02 sayfaları ve şematik koridor |
| Duyarlı çalışma alanı gezinmesi ve tema | Çalışan demo | Tarayıcı tercihi |
| Türkçe (varsayılan) ve İngilizce tam yerelleştirme | Çalışan, test edildi | Merkezi `apps/web/src/lib/i18n/` mimarisi, 348/348 TR ve EN anahtar kapsamı, `Accept-Language` destekli API hata mesajları, `pnpm check:i18n` otomasyonu ve kalıcı Türkçe-öncelikli proje kuralları (`AGENTS.md`). |
| Operasyon özeti | Görsel prototip | Örnek kayıtlardan türeyen şerit, koridor ve uyarılar |
| Açık demo pazaryeri | Çalışan demo, test edildi | Yerel oluşturma, düzenleme, arama, filtre, sıralama ve sayfalama |
| Demo taşıma durum seçici | Çalışan demo, test edildi | Tarayıcıda örnek durum saklama |
| Özel organizasyon yük kaydı | Backend bağlı, test edildi | İlan taslağı oluşturma, okuma, düzenleme ve arşivleme. Gerçek PostgreSQL, tenant ve tarayıcı testleri |
| Özel yük arama ve filtreleme | Backend bağlı, test edildi | Şehir/yük araması, ülke ve durum filtreleri, güvenli sıralama, sayfalama |
| Kimlik, organizasyon ve üyelik | Backend bağlı, test edildi | Kurgusal hesaplarla oturum açma/kapatma, dört rol ve şirket sınırı |
| Fleet, Drivers, Shipments, Routes, GPS, Documents, Finance, Notifications, Settings | Planlanıyor | İlgili demo yer tutucuları veya tanıtım sayfaları |
| Kayıt, doğrulama e-postası, kurtarma, şirket ve kullanıcı yönetimi | Planlanıyor | Sprint 04 |
| Açık borsa, teklifler, eşleştirme, ödeme ve iletişim kaydı | Planlanıyor | Ayrı ürün ve entegrasyon işleri |

Envanterdeki **1 ve 2** numaralı özellikler özel organizasyon akışında kısmen doğrulandı. İlan yayını, ekipman ayrıntıları, gelişmiş filtreler ve şirketler arası erişim envanter kapsamının kalan parçalarıdır. Envanter **10** için tarayıcı demosu ve özel kayıt arşivleme mevcut. Tekliften teslimata taşıma durum zinciri planlanıyor. Tamamlanan envanter özelliği ve üretim statüsü ataması yok.
