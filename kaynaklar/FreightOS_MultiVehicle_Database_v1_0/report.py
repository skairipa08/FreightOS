import json
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit

root = Path(__file__).parent
for name, font in [('R','arial'),('B','arialbd')]:
    pdfmetrics.registerFont(TTFont(name,'C:/Windows/Fonts/'+font+'.ttf'))
c = Canvas(str(root/'FreightOS_MultiVehicle_Veritabani_ve_Algoritma_Raporu_v1_0.pdf'), pagesize=(595,842), invariant=True)
c.setTitle('FreightOS | Ticari araç veritabanı ve algoritma raporu')
def label(x,y,t,size=11,color='#183452',face='R'):
    c.setFillColor(color)
    c.setFont(face,size)
    c.drawString(x,y,t)
def page(i,title):
    label(44,790,'FREIGHTOS     /     TEKNİK REFERANS                                    13.12.2026     •     v1.0',11,'#1754bf','B')
    label(44,725,title,25,'#13263d','B')
    label(44,35,'ARAÇ VE ENERJİ VERİSİ     /     '+str(i)+'     •     Kaynak dizini ve tam kayıtlar aynı klasördedir.',9)
def section(y,name,t):
    label(44,y,name,14,'#1754bf','B')
    for i,line in enumerate(simpleSplit(t,'R',11,495)):
        label(44,y-24-i*16,line)
def table(y,rows,pos):
    for i,row in enumerate(rows):
        c.setFillColor(['#f1f5fc','#e6eef9'][i%2] if i else '#17365b')
        c.rect(44,y-9-i*32,507,32,fill=1,stroke=0)
        for x,t in zip(pos,row):
            label(x,y+2-i*32,t,10,'#183452' if i else '#ffffff','R' if i else 'B')
page(1,'Ticari araç veritabanı')
section(675,'Hangi araca ne yüklenebilir?', '129 aday aile kaydı araştırma kapsamını gösterir. 35 teknik varyantta yalnız kaynağın bildirdiği alanlar kullanılır. Bir filonun kullanılabilir yükünü ruhsat, takılı ekipman, sürücü ve gerçek boş kütle belirler. Ad benzerliği teknik eşdeğerlik sağlamaz.')
table(555,[['Varyant','Boş kg','Azami kg','İstiap kg','Kaynak'],['Courier 100 PS benzin','1259','1930','671','Ford 01/2024 s.2'],['Courier 100 PS dizel','1317','1985','669','Ford 01/2024 s.2'],['350L Frigo Trend OT','2542','3500','958','Ford 08/2023 s.9'],['NPR 10','—','9800','—','Anadolu Isuzu']],[53,215,285,364,435])
section(365,'Ölçü tanımı', 'Tablodaki Ford satırlarında sürücü hariç, yakıt %90, en hafif donanım esas alınır. Courier için zeminde 1802 mm uzunluk, kemerler arasında 1220 mm genişlik ve arka kapıda 1120 mm yükseklik ayrı kısıtlardır. 2,9 m³ beyanı tek başına sığma garantisi vermez.')
section(242,'Enerji ve üstyapı', 'E-Transit Van için 68 kWh (Ford 03/2023 s.2), Kangoo Van E-Tech için 45 kWh (Renault Fransa) batarya bildirimi vardır. Kullanılabilir kapasite ve şarj kaybı ayrıca gerekir. Frigorifik kasa yardımcı enerjisi bilinmiyorsa maliyet eksiktir.')
section(125,'Veri izi', 'database.json içindeki source alanı sources.json anahtarına bağlanır. Teknik ayrıntılar vehicle_variants.json ve body_configurations.json içindedir.')
c.showPage()
page(2,'Tüketim ve sefer hesabı')
section(672,'Kanıt düzeyleri', 'A resmi kapsamı, B yayımlanmış test veya çalışmayı, C mühendislik senaryosunu, U doğrulanmamış kaydı belirtir. 29 gözlemin 16 tanesi karantinadadır. Courier EcoBlue için 5,4–5,5 L/100 km WLTP birleşik aralığı yüklü karayolu eğrisine çevrilemez.')
table(555,[['Kayıt','Koşul','L/100 km','Kanıt'],['ICCT 2017','19.300 kg yük, simülasyon','33,1','B'],['ICCT 2018','Kontrollü test','29,9','B'],['P02','0 / 10 / 25 ton yük','21 / 25,8 / 33','C']],[55,190,382,491])
section(395,'Ara değer ve maliyet', 'İki komşu yük noktası arasında oran (yük − alt yük) / (üst yük − alt yük) ile tüketim farkı çarpılıp alt değere eklenir. Alan dışında sonuç bilinmez. Enerji miktarı = karayolu km × tüketim / 100. Fiyat birimi enerji ile eşleşir. Eksik yol veya tarife kesin kâr üretmez.')
section(267,'Birden çok gönderi', 'Durakta teslim edilen yük çıkarılır, alınan yük eklenir. Sonraki kesimde kalan kütle ve hacim yeniden hesaplanır. Toplam kütle dingil dağılımını doğrulamaz. Her siparişin teslimi kendi alımından sonra gelir. Sınırlı arama tüm ağ için en iyi sonucu garanti etmez.')
section(145,'Doğrulama ve sınırlar', 'Beş C profili ve otuz nokta CPIE v0.2 s.5 ve 17 kaynaklıdır. 7,5–26 ton rijit sınıf aralıkları s.6 kaynaklıdır. Hafif ticari yük eğrileri, güncel geçiş ücretleri ve yasal uygunluk saha doğrulaması bekler. README.md içe aktarma ve kapsam sözlüğünü içerir.')
c.showPage()
page(3,'Şasi ve üstyapı sınırları')
section(670,'Şasi taşıma payı', 'Şasiye eklenecek kasa, ekipman ve yük aynı kütle bütçesini kullanır. Üreticinin azami üstyapı uzunluğu içeride kullanılabilir yük uzunluğu değildir. Aşağıdaki FUSO tek kabin örnekleri araç ruhsatına otomatik aktarılmaz.')
table(550,[['Model','Dingil (mm)','Şasi payı (kg)','Üstyapı sınırı (mm)'],['3S13','2500','1565','3500'],['7C18','4750','4855','7210'],['7C18e M','4450','4170','6718'],['7C18e L','4450','3650','6718']],[55,180,285,430])
section(350,'Çelişki kaydı', 'FUSO eCanter 7,49 t teknik tablo M paketi için 82,6 kWh, aynı sayfanın batarya açıklaması 83,6 kWh verir. M alanı boş bırakıldı. L için iki bölümde de 123,9 kWh yazılıdır. Bu değer nominaldir. Kaynaklar fuso-ice ve fuso-bev.')
section(225,'Farklı kütle tanımları', 'Ford Trucks 1833 DC teknik föyünde s.2 teknik üst sınır 19.000 kg, yasal toplam 18.000 kg olarak yer alır. Her iki değer kaynak kapsamıyla tutulur. Taşıyıcının güncel ruhsatı, üstyapı ve dingil kayıtları ayrıca gerekir.')
section(112,'Veri denetimi', '206 kayıt ve 21 kaynak için validate.py kullanılır. coverage.json kapsamı ve eksikleri listeler. Kurallar ayrı olarak rules.json içindedir.')
c.showPage()
page(4,'Pikap ve kompakt ticari araçlar')
section(670,'Kütle tanımını koruma', 'Toyota Türkiye verisinde Hilux yürür kütlesi sürücüyü içerir. İstiap sütunu sürücü hariçtir. Örneğin Adventure için 3210 − 2270 = 940 kg fark vardır. Bu değer, 1015 kg beyanı ile aynı tanımı taşımaz. Filo ruhsatı ve gerçek tartı olmadan ikisi de operasyonel kapasiteye kopyalanmaz.')
table(548,[['Model','Yürür kg','Azami kg','İstiap kg','L/100 km'],['Hilux Adventure','2270','3210','1015','9,9'],['Hilux Hi-Cruiser','2322','3250','1003','9,9'],['Hilux Invincible','2344','3250','981','10,0'],['City Cargo Vision','1525','—','930','5,5'],['City Cargo Dream','1567','—','908','5,5']],[53,213,297,382,467])
section(323,'Açık kasa ve kapalı bölüm', 'Hilux 4×4 açık kasa zemini 1555 × 1540 mm. 3500 kg frenli çekme kapasitesi ve 6300 kg katar üst sınırı birlikte uygulanır. Proace City Cargo yük bölümü 2167 × 1527 × 1200 mm ve beyan edilen hacim 4,4 m³. Kapı açıklığı bu ölçülerden çıkarılmaz.')
section(202,'Tüketim sınırı', 'Hilux 1GD-MHEV için birleşik dizel tüketimi, City Cargo 75 kW için WLTP birleşik değeri kaydedildi. Deney yükü bilinmiyor. Bu gözlemler araç yüküne göre tüketim eğrisi değildir. Hibrit motoru standart dizel profiline bağlamayın.')
section(95,'Kaynaklar', 'Toyota Türkiye teknik föyleri, s. 2. Kaynak anahtarları toyota-tr-hilux ve toyota-tr-city.')
c.save()
