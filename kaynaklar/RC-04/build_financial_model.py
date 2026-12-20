"""FreightOS RC-04 Güncel Finansal Model Oluşturucu (Orijinal Fatura Para Birimli, Formül Tabanlı)."""
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

OUT_DIR = Path(__file__).resolve().parent
XLSX_PATH = OUT_DIR / "FreightOS_RC-04_Finansal_Model_2026-12-20.xlsx"

# --- Görsel stiller (FreightOS sade, kurumsal palet) ---
NAVY = "10191E"
TEAL = "1B7F62"
MINT_BG = "E8F5F0"
WARN_BG = "FFF4E5"
UNK_BG = "F3F4F6"
SUB_BG = "EDF2F4"
WHITE = "FFFFFF"
THIN = Side(border_style="thin", color="CBD5E1")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

H_FILL = PatternFill("solid", fgColor=NAVY)
S_FILL = PatternFill("solid", fgColor=SUB_BG)
T_FILL = PatternFill("solid", fgColor=MINT_BG)
W_FILL = PatternFill("solid", fgColor=WARN_BG)
U_FILL = PatternFill("solid", fgColor=UNK_BG)

H_FONT = Font(color=WHITE, bold=True, size=10)
TITLE_FONT = Font(color=NAVY, bold=True, size=14)
SEC_FONT = Font(color=NAVY, bold=True, size=11)
BOLD = Font(bold=True)
NOTE_FONT = Font(italic=True, color="475569", size=9)
INPUT_FONT = Font(color="0B5394", bold=False)

def style_header(ws, row, max_col):
    for c in range(1, max_col + 1):
        cell = ws.cell(row, c)
        cell.fill = H_FILL
        cell.font = H_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER

def auto_widths(ws, widths):
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w

wb = Workbook()

# =========================================================
# 1. Kur_ve_Varsayimlar
# =========================================================
ws1 = wb.active
ws1.title = "Kur_ve_Varsayimlar"
ws1["A1"] = "FreightOS RC-04 — Resmî Döviz Kurları ve Modelleme Varsayımları"
ws1["A1"].font = TITLE_FONT
ws1["A2"] = "Rapor Tarihi: 20.12.2026 (Pazar) | Kullanılan Kur Günü: 18.12.2026 (Son resmî iş günü) | Mavi hücreler = girdi/varsayım"
ws1["A2"].font = NOTE_FONT

ws1["A4"] = "1. Resmî Döviz Kurları (Canlı XML Doğrulaması)"
ws1["A4"].font = SEC_FONT
headers = ["Parite", "Değer", "Kaynak", "Bülten / Tarih", "Kullanım Notu"]
for i, h in enumerate(headers, 1):
    ws1.cell(5, i, h)
style_header(ws1, 5, 5)

fx_rows = [
    ("USD/TRY", 51.3241, "TCMB Gösterge Niteliğinde Kur (ForexSelling)", "18.12.2026 / Bülten 2026/239", "USD faturalanan API/depolama maliyetleri için ana çevrim kuru"),
    ("EUR/TRY", 55.0322, "TCMB Gösterge Niteliğinde Kur (ForexSelling)", "18.12.2026 / Bülten 2026/239", "EUR faturalanan Hetzner/altyapı maliyetleri için ana çevrim kuru"),
    ("GBP/TRY", 65.7781, "TCMB Gösterge Niteliğinde Kur (ForexSelling)", "18.12.2026 / Bülten 2026/239", "Referans"),
    ("ECB EUR/USD", 1.0704, "ECB Reference Rate (eurofxref-daily.xml)", "2026-12-18", "Çapraz kur doğrulaması"),
    ("ECB EUR/TRY", 55.0372, "ECB Reference Rate (eurofxref-daily.xml)", "2026-12-18", "TCMB ile fark ~%0,009 (doğrulandı)"),
]
for idx, r in enumerate(fx_rows, start=6):
    for c, v in enumerate(r, 1):
        cell = ws1.cell(idx, c, v)
        cell.border = BORDER
        if c == 2:
            cell.font = INPUT_FONT
            cell.number_format = "#,##0.0000"

ws1["A12"] = "Önceki RC-02.1 karşılaştırması: RC-02.1'de 1 EUR = 39,00 TRY örnek kuru kullanılmıştı. 18.12.2026 TCMB resmî satış kuru 55,0322 TRY (+%41,1)."
ws1["A12"].font = Font(bold=True, color="9A3412", size=9)

ws1["A14"] = "2. Kullanıcı Başına Aylık Kullanım Varsayımları (Muhafazakâr Planlama)"
ws1["A14"].font = SEC_FONT
u_headers = ["Parametre", "Değer", "Birim", "Sınıf", "Açıklama"]
for i, h in enumerate(u_headers, 1):
    ws1.cell(15, i, h)
style_header(ws1, 15, 5)

assump_rows = [
    ("Kamyon rota sorgusu / aktif kullanıcı / ay", 45, "istek", "VARSAYIM", "Önbellek sonrası HERE gelişmiş kamyon+trafik çağrısı (pilot gözlemi bekleniyor)"),
    ("İşlemsel e-posta / aktif kullanıcı / ay", 6, "e-posta", "VARSAYIM", "Doğrulama, davet, parola sıfırlama ve bildirimler"),
    ("SMS (sürücü link/bildirim) / aktif kullanıcı / ay", 12, "SMS", "VARSAYIM", "Netgsm TR öncelikli (1 segment, KDV+ÖİV dahil standart tarife)"),
    ("Belge & yedek depolama / aktif kullanıcı / ay", 0.25, "GB", "VARSAYIM", "İmzalı PDF/CMR/ePOD ve ZIP dışa aktarım büyümesi (R2)"),
    ("Solo ücretsiz kampanya payı (aktif kullanıcı %)", 0.35, "%", "VARSAYIM", "365 gün ücretsiz Solo kampanya kohort oranı (lansman sonrası güncellenir)"),
    ("İzole destek / operasyon payı (kullanıcı başı / ay)", 45, "TRY", "TAHMIN", "İnsan destek, SLA izleme, hata triyajı tahmini (maaş sözleşmesi dışı kaba bütçe)"),
    ("Self-hosted Valhalla değerlendirme sunucusu (opsiyonel)", 0, "EUR/ay", "VARSAYIM", "1 = aktif (CX33 €8,99/ay) / 0 = devre dışı; başlangıçta HERE ücretsiz kota yeterli"),
    ("KDV oranı (yurt içi TRY yazılım/destek referansı)", 0.20, "%", "DOGRULANDI", "Onaylı müşteri abonelik fiyatları KDV hariçtir (MONETIZATION_STRATEGY_v1.0.md)"),
]
for idx, r in enumerate(assump_rows, start=16):
    for c, v in enumerate(r, 1):
        cell = ws1.cell(idx, c, v)
        cell.border = BORDER
        if c == 2:
            cell.font = INPUT_FONT
            cell.number_format = "0.0%" if r[2] == "%" else "#,##0.00"

ws1["A25"] = "3. Onaylı Müşteri Fiyatlandırması (KDV Hariç, TRY/ay — DEĞİŞTİRİLMEDİ)"
ws1["A25"].font = SEC_FONT
p_headers = ["Segment / Plan", "Kapasite", "Aylık Fiyat (TRY)", "Yıllık İndirimli Aylık (%20)", "Durum"]
for i, h in enumerate(p_headers, 1):
    ws1.cell(26, i, h)
style_header(ws1, 26, 5)

plans = [
    ("Carrier Solo", "1 motorlu araç", 499, "ONAYLI (lansman+12 ay kayıt=365 gün ücretsiz)"),
    ("Carrier Fleet Starter", "2–5 motorlu araç", 1500, "ONAYLI"),
    ("Carrier Fleet Pro", "6–10 motorlu araç", 3000, "ONAYLI"),
    ("Carrier Fleet Business", "11–30 motorlu araç", 7500, "ONAYLI"),
    ("Shipper Free", "5 ilan / ay", 0, "ONAYLI"),
    ("Shipper Starter", "50 ilan / ay", 2000, "ONAYLI"),
    ("Shipper Pro", "150 ilan / ay", 4000, "ONAYLI"),
    ("Shipper Business", "350 ilan / ay", 7500, "ONAYLI"),
    ("Shipper Corporate", "750 ilan / ay", 12500, "ONAYLI"),
]
for idx, (name, cap, price, status) in enumerate(plans, start=27):
    ws1.cell(idx, 1, name).border = BORDER
    ws1.cell(idx, 2, cap).border = BORDER
    c3 = ws1.cell(idx, 3, price)
    c3.number_format = "#,##0"
    c3.border = BORDER
    c4 = ws1.cell(idx, 4, f"=ROUND(C{idx}*0.8,0)")
    c4.number_format = "#,##0"
    c4.border = BORDER
    ws1.cell(idx, 5, status).border = BORDER

auto_widths(ws1, [44, 18, 22, 26, 50])

# =========================================================
# 2. Birim_Fiyatlar_Orijinal
# =========================================================
ws2 = wb.create_sheet("Birim_Fiyatlar_Orijinal")
ws2["A1"] = "Sağlayıcı Birim Fiyatları — Orijinal Fatura Para Birimiyle (20.12.2026)"
ws2["A1"].font = TITLE_FONT
ws2["A2"] = "Bilinmeyen ticari/sözleşmeli maliyetler sıfır sayılmaz; BILINMIYOR olarak ayrılır."
ws2["A2"].font = NOTE_FONT

b_headers = ["Sağlayıcı / Kalem", "Birim", "Para Birimi", "Birim Fiyat (Orijinal)", "Ücretsiz Kota / Ay", "Birim Fiyat (TRY)", "Durum", "Vergi & Önbellek / Lisans Notu"]
for i, h in enumerate(b_headers, 1):
    ws2.cell(4, i, h)
style_header(ws2, 4, 8)

prices = [
    ("HERE Routing v8 (Kamyon + Canlı Trafik)", "1.000 istek", "USD", 2.92, 5000, "DOGRULANDI", "Base Plan; kalıcı rota/geometri DB saklama yasak, kısa TTL"),
    ("HERE Routing v8 (Temel — binek, kamyon için KULLANILMAZ)", "1.000 istek", "USD", 0.88, 30000, "DOGRULANDI", "Yalnız bilgi amaçlı; kamyon modunda ikame edilmez"),
    ("PTV Developer v1 (Ticari AB/TR)", "1.000 istek", "EUR", None, 0, "BILINMIYOR", "Kurumsal sözleşme teklifi gerekli; 0 SAYILMAZ"),
    ("MET Norway Locationforecast 2.0", "istek", "EUR", 0.0, 999999999, "DOGRULANDI", "CC BY 4.0 ücretsiz, atıf + gerçek User-Agent zorunlu, 3 sa önbellek"),
    ("Open-Meteo Commercial Standard (Yedek SLA)", "sabit / ay", "USD", 29.0, 0, "DOGRULANDI", "1M çağrı/ay; MET Norway SLA sağlamadığından yedek"),
    ("Netgsm Standart SMS (TR Birincil)", "SMS", "TRY", 0.42, 0, "DOGRULANDI", "KDV (%20) + ÖİV (%10) dahil; başlangıç 1k paket ~0,90 TL, 10k toplu kampanya ~0,09 TL"),
    ("Twilio Turkey Outbound SMS (Yedek)", "segment", "USD", 0.0305, 0, "DOGRULANDI", "TR dışı şirketlerde URL engeli var; yalnız yedek/AB"),
    ("Resend Free", "sabit / ay", "USD", 0.0, 3000, "DOGRULANDI", "3.000 e-posta/ay, 100/gün tavan"),
    ("Resend Pro (50.000 e-posta/ay)", "sabit / ay", "USD", 20.0, 50000, "DOGRULANDI", "Günlük limit yok; aşım $0,90 / 1.000"),
    ("Resend Aşım", "1.000 e-posta", "USD", 0.90, 0, "DOGRULANDI", "50k Pro üstü"),
    ("Cloudflare R2 Standard (2026 güncel)", "GB-ay", "USD", 0.015, 10, "DOGRULANDI", "$0 egress; 01.01.2027 yeni hesaplarda $0,0185/GB-ay"),
    ("Cloudflare R2 Standard (01.01.2027 sonrası)", "GB-ay", "USD", 0.0185, 10, "DOGRULANDI", "Bütçe güvenliği için modelde üst fiyat olarak kullanılabilir"),
    ("Hetzner Cloud CX23 (2 vCPU / 4 GB)", "sabit / ay", "EUR", 5.99, 0, "DOGRULANDI", "KDV hariç; küçük yardımcı servisler"),
    ("Hetzner Cloud CX33 (4 vCPU / 8 GB)", "sabit / ay", "EUR", 8.99, 0, "DOGRULANDI", "KDV hariç; Pilot / Staging önerilen başlangıç"),
    ("Hetzner Cloud CPX21 (3 vCPU / 4 GB AMD)", "sabit / ay", "EUR", 9.49, 0, "DOGRULANDI", "KDV hariç; alternatif düzenli performans"),
    ("Hetzner Storage Box BX11 (1 TB yedek)", "sabit / ay", "EUR", 3.20, 0, "DOGRULANDI", "KDV hariç; şifreli Restic/Borg dış yedek"),
    ("KGM / HGS Resmî Ücretsiz REST API", "istek", "TRY", None, 0, "BILINMIYOR", "Açık ücretsiz API yok; sözleşmeli/manuel override doğrulaması gerekli"),
    ("Ödeme / Sanal POS / e-Fatura Entegrasyonu", "işlem", "TRY", None, 0, "BILINMIYOR", "Henüz bağlanmadı (ticari lansman kapısı kapalı)"),
]

for idx, (name, unit, cur, price, free_q, status, note) in enumerate(prices, start=5):
    ws2.cell(idx, 1, name).border = BORDER
    ws2.cell(idx, 2, unit).border = BORDER
    ws2.cell(idx, 3, cur).border = BORDER
    c_price = ws2.cell(idx, 4, price if price is not None else "BILINMIYOR")
    c_price.border = BORDER
    if price is not None:
        c_price.font = INPUT_FONT
        c_price.number_format = "#,##0.0000" if price < 1 and price > 0 else "#,##0.00"
    else:
        c_price.fill = U_FILL
        c_price.alignment = Alignment(horizontal="center")

    c_free = ws2.cell(idx, 5, free_q)
    c_free.border = BORDER
    c_free.number_format = "#,##0"

    c_try = ws2.cell(idx, 6)
    c_try.border = BORDER
    if price is None:
        c_try.value = "BILINMIYOR"
        c_try.fill = U_FILL
        c_try.alignment = Alignment(horizontal="center")
    else:
        c_try.value = f'=IF(C{idx}="USD",D{idx}*Kur_ve_Varsayimlar!$B$6,IF(C{idx}="EUR",D{idx}*Kur_ve_Varsayimlar!$B$7,D{idx}))'
        c_try.number_format = "#,##0.00"

    c_st = ws2.cell(idx, 7, status)
    c_st.border = BORDER
    c_st.fill = T_FILL if status == "DOGRULANDI" else U_FILL
    c_st.alignment = Alignment(horizontal="center")
    ws2.cell(idx, 8, note).border = BORDER

auto_widths(ws2, [46, 15, 11, 18, 16, 16, 14, 52])

# =========================================================
# 3. Senaryo_Matrisi (100 / 500 / 1.000 / 5.000 / 10.000)
# =========================================================
ws3 = wb.create_sheet("Senaryo_Matrisi")
ws3["A1"] = "Aylık Maliyet Senaryoları (100 → 10.000 Aktif Kullanıcı) — Formül Tabanlı"
ws3["A1"].font = TITLE_FONT
ws3["A2"] = "Tüm tutarlar 18.12.2026 TCMB resmî satış kurlarından orijinal fatura para birimlerine göre otomatik hesaplanır. KDV hariçtir (Netgsm SMS KDV+ÖİV dahil)."
ws3["A2"].font = NOTE_FONT

cols = ["Kalem (Aylık)", "Orijinal Para Birimi", "100 Kullanıcı", "500 Kullanıcı", "1.000 Kullanıcı", "5.000 Kullanıcı", "10.000 Kullanıcı"]
for i, h in enumerate(cols, 1):
    ws3.cell(4, i, h)
style_header(ws3, 4, 7)

users = [100, 500, 1000, 5000, 10000]
ws3.cell(5, 1, "Aktif Kullanıcı Sayısı").font = BOLD
ws3.cell(5, 2, "adet")
for i, u in enumerate(users, 3):
    c = ws3.cell(5, i, u)
    c.font = INPUT_FONT
    c.number_format = "#,##0"
    c.border = BORDER
ws3.cell(5, 1).border = BORDER
ws3.cell(5, 2).border = BORDER

# Helper: sabit altyapı kademesi (Hetzner EUR)
# 100: 1x CX33 + BX11 = 12.19 EUR
# 500: 2x CX33 + BX11 = 21.18 EUR
# 1000: 3x CX33 + 2x BX11 = 33.37 EUR
# 5000: 6x CX33 + 3x BX11 = 63.54 EUR
# 10000: 10x CX33 + 5x BX11 = 105.90 EUR
infra_nodes = [1, 2, 3, 6, 10]
box_nodes = [1, 1, 2, 3, 5]

rows_spec = [
    (6, "Hetzner Cloud Node Adedi (CX33)", "adet", infra_nodes, "#,##0"),
    (7, "Hetzner Storage Box Adedi (BX11)", "adet", box_nodes, "#,##0"),
    (8, "Sabit Altyapı + Yedek (EUR)", "EUR", [f"={get_column_letter(c)}6*Birim_Fiyatlar_Orijinal!$D$18+{get_column_letter(c)}7*Birim_Fiyatlar_Orijinal!$D$20+Kur_ve_Varsayimlar!$B$22*Birim_Fiyatlar_Orijinal!$D$18" for c in range(3, 8)], "#,##0.00"),
    (9, "Sabit Altyapı + Yedek (TRY)", "TRY", [f"={get_column_letter(c)}8*Kur_ve_Varsayimlar!$B$7" for c in range(3, 8)], "#,##0"),
    (10, "Rota + Trafik İsteği (HERE Kamyon, aylık adet)", "istek", [f"={get_column_letter(c)}5*Kur_ve_Varsayimlar!$B$16" for c in range(3, 8)], "#,##0"),
    (11, "Rota + Trafik Maliyeti (USD, 5k ücretsiz sonrası)", "USD", [f"=MAX(0,{get_column_letter(c)}10-Birim_Fiyatlar_Orijinal!$E$5)/1000*Birim_Fiyatlar_Orijinal!$D$5" for c in range(3, 8)], "#,##0.00"),
    (12, "Rota + Trafik Maliyeti (TRY)", "TRY", [f"={get_column_letter(c)}11*Kur_ve_Varsayimlar!$B$6" for c in range(3, 8)], "#,##0"),
    (13, "SMS Adedi (Netgsm TR)", "SMS", [f"={get_column_letter(c)}5*Kur_ve_Varsayimlar!$B$18" for c in range(3, 8)], "#,##0"),
    (14, "SMS Maliyeti (TRY, standart 0,42 TL KDV+ÖİV dahil)", "TRY", [f"={get_column_letter(c)}13*Birim_Fiyatlar_Orijinal!$D$10" for c in range(3, 8)], "#,##0"),
    (15, "E-posta Adedi (Resend)", "e-posta", [f"={get_column_letter(c)}5*Kur_ve_Varsayimlar!$B$17" for c in range(3, 8)], "#,##0"),
    (16, "E-posta Maliyeti (USD, 3k free / 50k $20)", "USD", [f"=IF({get_column_letter(c)}15<=3000,0,Birim_Fiyatlar_Orijinal!$D$13+MAX(0,{get_column_letter(c)}15-50000)/1000*Birim_Fiyatlar_Orijinal!$D$14)" for c in range(3, 8)], "#,##0.00"),
    (17, "E-posta Maliyeti (TRY)", "TRY", [f"={get_column_letter(c)}16*Kur_ve_Varsayimlar!$B$6" for c in range(3, 8)], "#,##0"),
    (18, "Belge Depolama (R2, 2027 tarifesi $0,0185/GB, 10 GB free)", "USD", [f"=MAX(0,{get_column_letter(c)}5*Kur_ve_Varsayimlar!$B$19-10)*Birim_Fiyatlar_Orijinal!$D$16" for c in range(3, 8)], "#,##0.00"),
    (19, "Belge Depolama Maliyeti (TRY)", "TRY", [f"={get_column_letter(c)}18*Kur_ve_Varsayimlar!$B$6" for c in range(3, 8)], "#,##0"),
    (20, "İzleme / Hata Takip Tahmini (Free -> Paid ölçek, USD)", "USD", [0, 0, 26, 80, 180], "#,##0.00"),
    (21, "İzleme / Hata Takip (TRY)", "TRY", [f"={get_column_letter(c)}20*Kur_ve_Varsayimlar!$B$6" for c in range(3, 8)], "#,##0"),
    (22, "BİLİNEN TOPLAM TEKNİK MALİYET (TRY / ay)", "TRY", [f"={get_column_letter(c)}9+{get_column_letter(c)}12+{get_column_letter(c)}14+{get_column_letter(c)}17+{get_column_letter(c)}19+{get_column_letter(c)}21" for c in range(3, 8)], "#,##0"),
    (23, "BİLİNEN TOPLAM TEKNİK MALİYET (EUR / ay)", "EUR", [f"={get_column_letter(c)}22/Kur_ve_Varsayimlar!$B$7" for c in range(3, 8)], "#,##0.00"),
    (24, "Aktif Kullanıcı Başına Teknik Maliyet (TRY / ay)", "TRY", [f"={get_column_letter(c)}22/{get_column_letter(c)}5" for c in range(3, 8)], "#,##0.00"),
    (25, "Tahmini Destek & Operasyon (TRY / ay — TAHMİN)", "TRY", [f"={get_column_letter(c)}5*Kur_ve_Varsayimlar!$B$21" for c in range(3, 8)], "#,##0"),
    (26, "TOPLAM TEKNİK + DESTEK BÜTÇESİ (TRY / ay)", "TRY", [f"={get_column_letter(c)}22+{get_column_letter(c)}25" for c in range(3, 8)], "#,##0"),
    (27, "Ücretsiz Solo Kampanya Maruziyeti (Teknik Pay, TRY / ay)", "TRY", [f"={get_column_letter(c)}22*Kur_ve_Varsayimlar!$B$20" for c in range(3, 8)], "#,##0"),
    (28, "Yıllık Solo Ücretsiz Kampanya Riski (TRY / yıl)", "TRY", [f"={get_column_letter(c)}27*12" for c in range(3, 8)], "#,##0"),
    (29, "Bilinmeyen Kalemler (PTV, HGS API, POS, Hukuk)", "-", ["BILINMIYOR"]*5, "@"),
]

for r, label, cur, vals, fmt in rows_spec:
    c1 = ws3.cell(r, 1, label)
    c2 = ws3.cell(r, 2, cur)
    c1.border = BORDER
    c2.border = BORDER
    if r in (22, 26):
        c1.font = BOLD; c1.fill = T_FILL; c2.fill = T_FILL
    elif r in (27, 28):
        c1.font = BOLD; c1.fill = W_FILL; c2.fill = W_FILL
    elif r == 29:
        c1.fill = U_FILL; c2.fill = U_FILL
    for i, v in enumerate(vals, 3):
        cell = ws3.cell(r, i, v)
        cell.border = BORDER
        cell.number_format = fmt
        if r in (22, 26):
            cell.font = BOLD; cell.fill = T_FILL
        elif r in (27, 28):
            cell.font = BOLD; cell.fill = W_FILL
        elif r == 29:
            cell.fill = U_FILL; cell.alignment = Alignment(horizontal="center")

auto_widths(ws3, [48, 18, 16, 16, 16, 16, 16])

# =========================================================
# 4. Kur_ve_Kullanim_Duyarliligi (1.000 & 5.000 kullanıcı)
# =========================================================
ws4 = wb.create_sheet("Kur_ve_Kullanim_Duyarliligi")
ws4["A1"] = "Kur ve Kullanım Duyarlılık Analizi (TRY / ay, 1.000 Aktif Kullanıcı Bazlı)"
ws4["A1"].font = TITLE_FONT
ws4["A2"] = "Yalnız teknik maliyeti (dövizli kalemler + Netgsm TL SMS) içerir. Satır = Kur Şoku, Sütun = Kullanım Çarpanı."
ws4["A2"].font = NOTE_FONT

ws4.cell(4, 1, "Kur Şoku \\ Kullanım Çarpanı")
mults = [0.5, 1.0, 2.0, 3.0]
for i, m in enumerate(mults, 2):
    ws4.cell(4, i, m).number_format = '0.0"x"'
style_header(ws4, 4, 5)

fx_shocks = [(-0.10, "-%10 (TL değerlenir)"), (0.0, "Baz (TCMB 18.12.2026)"), (0.15, "+%15 Kur Artışı"), (0.30, "+%30 Kur Artışı")]
for r_idx, (shock, label) in enumerate(fx_shocks, start=5):
    c1 = ws4.cell(r_idx, 1, label)
    c1.border = BORDER
    c1.font = BOLD
    for c_idx, m in enumerate(mults, start=2):
        # 1000 kullanıcı sütunu E: dövizli kısım = E9+E12+E17+E19+E21, TL SMS = E14
        col_l = get_column_letter(c_idx)
        formula = f"=(Senaryo_Matrisi!$E$9)*(1+{shock})+((Senaryo_Matrisi!$E$12+Senaryo_Matrisi!$E$17+Senaryo_Matrisi!$E$19)*(1+{shock})+Senaryo_Matrisi!$E$14)*{m}+Senaryo_Matrisi!$E$21*(1+{shock})"
        cell = ws4.cell(r_idx, c_idx, formula)
        cell.border = BORDER
        cell.number_format = "#,##0"
        if shock == 0 and m == 1.0:
            cell.fill = T_FILL
            cell.font = BOLD

auto_widths(ws4, [30, 18, 18, 18, 18])

# =========================================================
# 5. Katki_Marji_ve_Solo_Riski
# =========================================================
ws5 = wb.create_sheet("Katki_Marji_ve_Solo_Riski")
ws5["A1"] = "Ticari Abonelik Katkı Marjları ve Önerilen Solo Bütçe Eşikleri"
ws5["A1"].font = TITLE_FONT
ws5["A2"] = "Onaylı fiyatlar değiştirilmemiştir (KDV hariç TRY). Bütçe eşikleri YALNIZ ÖNERİDİR; otomatik olarak etkinleştirilmemiştir."
ws5["A2"].font = NOTE_FONT

m_headers = ["Plan", "Aylık Gelir (TRY)", "Örnek Kullanıcı (Tahmin)", "Birim Teknik Maliyet (1k baz, TRY)", "Plan Teknik Maliyet (TRY)", "Brüt Katkı (TRY)", "Katkı Marjı (%)"]
for i, h in enumerate(m_headers, 1):
    ws5.cell(4, i, h)
style_header(ws5, 4, 7)

plan_users = [
    ("Carrier Solo", "Kur_ve_Varsayimlar!C27", 1),
    ("Carrier Fleet Starter (2–5 araç)", "Kur_ve_Varsayimlar!C28", 2),
    ("Carrier Fleet Pro (6–10 araç)", "Kur_ve_Varsayimlar!C29", 3),
    ("Carrier Fleet Business (11–30 araç)", "Kur_ve_Varsayimlar!C30", 6),
    ("Shipper Free (5 ilan)", "Kur_ve_Varsayimlar!C31", 1),
    ("Shipper Starter (50 ilan)", "Kur_ve_Varsayimlar!C32", 1),
    ("Shipper Pro (150 ilan)", "Kur_ve_Varsayimlar!C33", 2),
    ("Shipper Business (350 ilan)", "Kur_ve_Varsayimlar!C34", 3),
    ("Shipper Corporate (750 ilan)", "Kur_ve_Varsayimlar!C35", 5),
]
for idx, (pname, pref, usr) in enumerate(plan_users, start=5):
    ws5.cell(idx, 1, pname).border = BORDER
    c_rev = ws5.cell(idx, 2, f"={pref}")
    c_rev.number_format = "#,##0"; c_rev.border = BORDER
    c_u = ws5.cell(idx, 3, usr)
    c_u.font = INPUT_FONT; c_u.number_format = "#,##0"; c_u.border = BORDER
    c_unit = ws5.cell(idx, 4, "=Senaryo_Matrisi!$E$24")
    c_unit.number_format = "#,##0.00"; c_unit.border = BORDER
    c_cost = ws5.cell(idx, 5, f"=C{idx}*D{idx}")
    c_cost.number_format = "#,##0.00"; c_cost.border = BORDER
    c_cm = ws5.cell(idx, 6, f"=B{idx}-E{idx}")
    c_cm.number_format = "#,##0.00"; c_cm.border = BORDER
    c_pct = ws5.cell(idx, 7, f'=IF(B{idx}=0,"SUBVANSE",(B{idx}-E{idx})/B{idx})')
    c_pct.number_format = "0.0%"; c_pct.border = BORDER
    if pname.startswith("Shipper Free"):
        c_cm.fill = W_FILL; c_pct.fill = W_FILL

ws5["A16"] = "Önerilen Solo Kampanya Aylık Bütçe Uyarı Eşikleri (ETKİNLEŞTİRİLMEDİ)"
ws5["A16"].font = SEC_FONT
t_headers = ["Eşik Kademesi", "Aylık Tutar (TRY)", "Tetikleyici Aksiyon Önerisi", "Durum"]
for i, h in enumerate(t_headers, 1):
    ws5.cell(17, i, h)
style_header(ws5, 17, 4)

thresholds = [
    ("Bilgilendirme (%50)", 10000, "Haftalık kullanım ve önbellek isabet oranı incelemesi", "ONERI (pasif)"),
    ("Uyarı (%80)", 20000, "Kurucu/finans onayı + self-hosted Valhalla değerlendirmesi başlat", "ONERI (pasif)"),
    ("Kritik (%100)", 30000, "Yeni Solo kayıtlarını manuel duraklatma seçeneği değerlendirilir (kazanılmış haklar korunur)", "ONERI (pasif)"),
]
for idx, (lbl, amt, act, st) in enumerate(thresholds, start=18):
    ws5.cell(idx, 1, lbl).border = BORDER
    c_a = ws5.cell(idx, 2, amt); c_a.number_format = "#,##0"; c_a.border = BORDER; c_a.font = INPUT_FONT
    ws5.cell(idx, 3, act).border = BORDER
    ws5.cell(idx, 4, st).border = BORDER

auto_widths(ws5, [36, 18, 22, 24, 22, 18, 16])

# =========================================================
# 6. Kaynaklar_ve_Notlar
# =========================================================
ws6 = wb.create_sheet("Kaynaklar_ve_Notlar")
ws6["A1"] = "Doğrulanan Resmî Kaynaklar ve RC-02.1 → RC-04 Farkları"
ws6["A1"].font = TITLE_FONT

k_headers = ["Kategori", "Kaynak", "URL / Referans", "Doğrulama Tarihi"]
for i, h in enumerate(k_headers, 1):
    ws6.cell(3, i, h)
style_header(ws6, 3, 4)

sources = [
    ("Kur", "TCMB Gösterge Kurları (Bülten 2026/239)", "https://www.tcmb.gov.tr/kurlar/today.xml", "18.12.2026"),
    ("Kur", "ECB Euro Foreign Exchange Reference Rates", "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml", "18.12.2026"),
    ("Altyapı", "Hetzner Cloud (CX23/CX33/CPX21)", "https://www.hetzner.com/cloud", "20.12.2026"),
    ("Yedek", "Hetzner Storage Box BX11", "https://www.hetzner.com/storage/storage-box", "20.12.2026"),
    ("Depolama", "Cloudflare R2 Pricing (01.01.2027 $0,0185 geçişi)", "https://developers.cloudflare.com/r2/pricing/", "20.12.2026"),
    ("Rota", "HERE Location Services Base Plan", "https://www.here.com/get-started/pricing", "20.12.2026"),
    ("E-posta", "Resend Pricing", "https://resend.com/pricing", "20.12.2026"),
    ("SMS (TR)", "Netgsm SMS Fiyatları", "https://www.netgsm.com.tr/fiyatlar", "20.12.2026"),
    ("SMS (Yedek)", "Twilio Turkey SMS Pricing & URL Kısıtı", "https://www.twilio.com/en-us/sms/pricing/tr", "20.12.2026"),
    ("Hava Durumu", "Open-Meteo Commercial Pricing", "https://open-meteo.com/en/pricing", "20.12.2026"),
    ("Fiyatlandırma", "FreightOS Monetization Strategy v1.0", "docs/business/MONETIZATION_STRATEGY_v1.0.md", "16.12.2026"),
]
for idx, r in enumerate(sources, start=4):
    for c, v in enumerate(r, 1):
        ws6.cell(idx, c, v).border = BORDER

auto_widths(ws6, [18, 46, 56, 16])

wb.save(XLSX_PATH)

# --- Konsol doğrulama özeti (formüllerle birebir aynı matematik) ---
usd_try, eur_try = 51.3241, 55.0322
print(f"SAVED: {XLSX_PATH}")
print(f"FX: USD/TRY={usd_try}, EUR/TRY={eur_try} (TCMB 18.12.2026 Bulten 2026/239)")
for u, n, b, mon_usd in zip(users, infra_nodes, box_nodes, [0, 0, 26, 80, 180]):
    infra_eur = n * 8.99 + b * 3.20
    infra_try = infra_eur * eur_try
    route_usd = max(0, u * 45 - 5000) / 1000 * 2.92
    sms_try = u * 12 * 0.42
    emails = u * 6
    email_usd = 0 if emails <= 3000 else 20 + max(0, emails - 50000) / 1000 * 0.90
    r2_usd = max(0, u * 0.25 - 10) * 0.0185
    tot_try = infra_try + (route_usd + email_usd + r2_usd + mon_usd) * usd_try + sms_try
    solo_try = tot_try * 0.35
    print(f"u={u:>5}: tech={tot_try:>10,.0f} TRY ({tot_try/eur_try:>8,.2f} EUR) | per_user={tot_try/u:>6.2f} TRY | solo_35%_mo={solo_try:>9,.0f} TRY")
