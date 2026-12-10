# Sprint 06 ilerleme kaydı

## A · Başlangıç ve veri modeli

Sprint 05 ucu `fb66c06`, çalışma ağacı temiz ve uzak `main` `065dfd6`. Sprint 04 PR #1 açık taslak. Sprint 04.5 ve 05 yerel. Kullanıcı açık GitHub görünürlüğünü onayladı. Gönderim, geçmişin güvenlik ve yeniden dağıtım denetimine bağlı.

`FreightOS_CPIE_Veritabani_ve_Algoritma_Raporu_v0_2.pdf` ürün kaynaklarında, çalışma alanında ve Codex eklerinde bulunamadı. Finans kapsamı envanter 68–81, ayrıntılı ürün ağacının 9. sayfası ve sprint talebindeki formüllerden alındı. PDF’nin 12–17. sayfalarına bağlı satır mutabakatı açık.

Sprint 05 plan aralığını veritabanında denetler. Fiilî zamanlar durum geçiş saatleridir ve kilometre kaydı isteğe bağlıdır. Erken operasyon mümkün, eksik veya sıra dışı fiilî değerler hesap ve kalibrasyon girdisi yapılmayacak. Yeni sefer anlık görüntüsü navlun, para birimi ve kayıtlı mesafeyi korur. Eski seferlerde geçmiş navlun sonradan düzenlenmiş yükten kopyalanmaz.

Prisma üretimi ve derleme geçti. Mevcut PostgreSQL entegrasyonu 22/22, finance migration aynı test veritabanında uygulandı.

## B · Hesap çekirdeği

Decimal aritmetik, P02 interpolasyonu, kur snapshot girdisi, eksik maliyet, çift sayım, kural tabanlı açıklamalar ve fiilî sefer veri denetimi eklendi. Birim testleri 9/9. Brief’in sentetik P02 toplamları hesaplandı. PDF gider satırları bulunmadığından diğer girdiler bağımsız test örneğidir.

## C · Finans kayıtları ve API

Sürümlü şirket, araç, sürücü ve tüketim profilleri. Değişmez tahmin ve gider satırları. Tamamlanmış sefer gelir/gider kaydı, idempotent tekrar, gerekçeli ters kayıt ve maliyet kapsamı doğrulanmış mutabakat. Tahmin önizleme, üç senaryo, geçmiş ve şirket izolasyonu API düzeyinde etkin. Ayrı PostgreSQL entegrasyonu 25/25. Prisma DLL çalışma ağacında bir yeniden üretimi kilitledi. Üretilmiş istemciyle TypeScript ve PostgreSQL testleri geçti. Tam derleme için ayrı inceleme çalışma ağacı hazırlandı.

## D · Finans çalışma alanı

Finans genel bakışı, teklif ve sefer analizi, sürümlü profil formları, gider/gelir defteri, senaryo ve mutabakat görünümleri bağlandı. Yük ve sefer eylemleri doğru kaydı açar. Finans önbelleği şirket ve kullanıcıya göre ayrılır. TR/EN/DE sözlüğü ve mevcut açık/koyu tema kullanılır. Web tip denetimi başarılı.

Sprint 04.5 [taslak PR #2](https://github.com/skairipa08/FreightOS/pull/2) ve Sprint 05 [taslak PR #3](https://github.com/skairipa08/FreightOS/pull/3) gönderildi. Dört Quality işi başarıyla tamamlandı.

## E · Kabul ve sürüm doğrulaması

Temiz PostgreSQL kurulumu ve Sprint 05’ten yükseltme doğrulandı. Teklif, senaryo, fiilî gelir/gider, mutabakat ve şirket izolasyonu tarayıcı kabul akışından geçti. Finans tabloları klavye odağı aldı. [Sprint raporu](SPRINT_06_REPORT.md)

Kabul commit’i `7875d9f` Gitleaks denetiminden geçti, Sprint 05 tabanlı taslak PR açıldı. GitHub Actions Quality iki olayda da başarılı. [Taslak PR #4](https://github.com/skairipa08/FreightOS/pull/4) · [Push CI](https://github.com/skairipa08/FreightOS/actions/runs/48548071070) · [PR CI](https://github.com/skairipa08/FreightOS/actions/runs/48548084115)
