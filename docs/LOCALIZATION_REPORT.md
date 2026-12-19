# FreightOS — Küresel Yerelleştirme ve Kalıcı Dil Politikası Raporu

**Tarih:** 19 Aralık 2026  
**Dal:** `global_localization_turkish_policy`

## 1. Kalıcı Proje Kuralları

[AGENTS.md](../AGENTS.md) dosyasına **Kalıcı Dil ve Yerelleştirme Politikası** eklendi:

- FreightOS'un birincil ve varsayılan dili **Türkçe (`tr-TR`)**'dir.
- Gelecekteki tüm yeni özellikler, sayfalar, bileşenler, bildirimler, dokümantasyon ve raporlar **yalnızca Türkçe** geliştirilecektir.
- Proje sahibi açıkça talep etmedikçe yeni geliştirmeler için İngilizce (`en`) çeviri eklenmeyecektir.
- Mevcut İngilizce çeviri altyapısı ve tamamlanmış çeviriler korunmuştur.
- Henüz çevrilmemiş anahtarlar çalışma zamanı hatası veya ham anahtar göstermeden güvenli biçimde Türkçeye (`tr-TR`) geri düşer.
- `pnpm check:i18n` komutu Türkçe kapsamı zorunlu kılar; gelecek İngilizce çevirilerin beklemede kalmasına izin verir (`--strict-en` bayrağı tam TR/EN eşleşmesini denetler).

## 2. Tamamlanan Yerelleştirme Kapsamı

- **Merkezi i18n mimarisi (`apps/web/src/lib/i18n/`):** `types.ts`, `tr.ts`, `en.ts`, `index.ts` ve `I18nProvider` / `LanguageSwitcher` bileşenleri (`useSyncExternalStore` ile hydration-güvenli, `localStorage` + çerez kalıcılığı, `<html lang="tr|en">` eşlemesi).
- **Tanıtım ve ürün sayfaları:** `/`, tüm 12 `[slug]` iç sayfası, `SiteHeader`, `CorridorSchematic`, alt bilgi ve erişilebilirlik etiketleri.
- **Açık demo çalışma alanı:** `/app/[section]` altındaki tüm 11 bölüm, `AppSidebar`, `AppHeader`, `CommandPalette`, `Dashboard`, `Marketplace`, `FreightTable`, `DetailPanel`, `ListingForm` ve `Dialog`.
- **Özel çalışma alanı (backend bağlı):** `/private-workspace`, `PrivateWorkspaceShell`, `PrivateWorkspace`, `FreightEditor` ve `api-client.ts` (`Accept-Language` başlığı iletimi).
- **Backend hata yerelleştirmesi:** `apps/api/src/http.ts` içinde API sözleşmesini bozmadan `Accept-Language` başlığına göre Türkçe (varsayılan) ve İngilizce standart hata mesajları.
- **Yerelleştirilmiş biçimlendirme:** `Intl.NumberFormat` ve `Intl.DateTimeFormat` ile para birimi, sayı ve tarih gösterimleri (`tr-TR` / `en-DE`).
- **Tasarım ve uyumluluk:** Mevcut renkler, düzen, tipografi ve bileşenler korundu; mobil dil seçici genişlikleri ve `notifications-btn` CSS seçicisi dile bağımsız hale getirildi.

## 3. Otomatik Kontroller ve Test Sonuçları

| Kontrol | Sonuç |
|---|---|
| `pnpm check:i18n` | Geçti (TR=348, EN=348/348, %100.0) |
| `node scripts/check-i18n.mjs --strict-en` | Geçti (%100 TR/EN kapsam ve yer tutucu uyumu) |
| `pnpm lint` | Geçti (0 hata; mevcut 1 TanStack Table uyarısı) |
| `pnpm typecheck` | Geçti (4/4 paket) |
| `pnpm build` | Geçti (3/3 paket, 27/27 statik sayfa) |
| `pnpm test` | Geçti (4/4 API birim testi) |
| `pnpm test:e2e` | Geçti (11/11 Playwright testi; axe WCAG A/AA, TR varsayılan, EN geçiş kalıcılığı ve 360–1920px taşma testi dahil) |

## 4. Bilinen Sınırlar

- Bu çalışma ortamında yerel PostgreSQL servisi çalıştırılmadığından `tests/backend/private-workspace.spec.ts` ve `pnpm test:integration` testleri çalıştırılmadı; ilgili test seçicileri güncellendi.
- Demo kayıtları (`origin`, `destination`, `cargo`, `weight`, `date`) özgün iş/örnek kayıtları olarak korunmuştur; yalnızca arayüz metinleri, durum etiketleri ve sayısal/tarihsel biçimlendirmeler yerelleştirilmiştir.
- Uzak depo (`git remote`) durumu ayrıca kontrol edilmektedir.
