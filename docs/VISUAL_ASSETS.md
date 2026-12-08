# Sprint 04.5 görsel varlık manifesti

| Depo yolu | Kaynak ve kullanım |
|---|---|
| `apps/web/public/visuals/freight-highway-{640,1024,1536}.webp` | OpenAI ImageGen ile üretilen kurgusal Avrupa otoyolu sahnesi. Ana sayfa ve Access kabuğu. Pillow ile üç WebP boyutuna dönüştürüldü. |
| `apps/web/public/visuals/freight-terminal.webp` | OpenAI ImageGen ile üretilen kurgusal lojistik terminali sahnesi. Ürün vizyonu bölümü. Pillow ile 1000 px genişliğinde WebP. |
| `apps/web/public/visuals/europe-natural-earth.webp` | Natural Earth 1:110m Admin 0 Countries, vector v5.1.2. Kamu malı. 61° boylam × 29° enlem pencere, 1200 × 720 equirectangular kırpım, WebP. Şehir işaretleri tipli WGS84 koordinatlarıyla aynı dönüşümü kullanır. [Veri](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_admin_0_countries.geojson) · [Koşullar](https://www.naturalearthdata.com/about/terms-of-use/) |
| `apps/web/public/previews/{dashboard,marketplace}.png` | FreightOS tarayıcı demosunun ekran görüntüleri. Next Image, ana sayfada istenen genişliğe uygun formatta sunar. |
| `docs/screenshots/sprint-04.5/` | Playwright tarayıcı kanıtları. Özel ekranlar ayrılmış yerel test veritabanındaki kurgusal hesaplar ve şirketlerle açıldı. |

Örnek bağlantılar taşıma ilişkilerini görselleştirir. GPS, kamyon rotası ve gerçek filo konumu göstermez.
