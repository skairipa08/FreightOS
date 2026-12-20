# FreightOS Self-Hosted Valhalla Yönlendirme Yığını (LD-02)

Bu dizin, `infrastructure/marmara/` prototipini bozmadan genişleten, sürümlemeli, sağlık kontrollü ve geri alınabilir (`rollback`) self-hosted **Valhalla 3.9.3** (MIT) özel HTTP ağ geçidini ve Docker dağıtım dosyalarını içerir.

## Bileşenler

- `Dockerfile`: `python:3.12-slim-bookworm` + `osmium-tool` + `pyvalhalla==3.9.3` + `osmium==4.4.0`, kök olmayan `valhalla` kullanıcısı (`uid 10001`).
- `build_dataset.py`: Geofabrik `.osm.pbf` MD5/SHA-256 doğrulaması, bölge kırpma (`marmara` veya `turkey`), gerçek OSM şehir/ilçe `places.json` indeksi, Valhalla tile derleme, `manifest.json` köken (provenance) kaydı ve atomik `active.json` / `previous.json` aktivasyonu + `rollback`.
- `gateway.py`: `CustomRoutingAdapter` (`CUSTOM_ROUTING_BASE_URL`) ile tam uyumlu `ThreadingHTTPServer` ağ geçidi:
  - `GET /health` ve `GET /ready` (LD-01/LD-02 canlı sağlık kontrolü)
  - `GET /provenance` (aktif/önceki sürüm, MD5/SHA-256, ODbL atfı, kısıtlar)
  - `POST /geocode` (gerçek OSM yerleşim indeksi)
  - `POST /truck-routes` (`weight` ve `axle_load` kg → **metrik ton** dönüşümü, `height`/`width`/`length`/`axle_count`, alternatifler, yüklü/boş bacak desteği, gerçek yol geometrisi ve segment özellikleri)
  - `POST /progress` (sürücü ön plan ilerleme kontrolü)
  - `POST /admin/reload` (`active.json` güncellemesini güvenli yeniden yükleme)
- `compose.valhalla.yaml`: Yalnız `127.0.0.1:${VALHALLA_PORT:-8077}` loopback bağlantısı, `read_only: true`, `no-new-privileges`, `cap_drop: [ALL]`, iç ağ (`internal: true`).
- `validate_and_benchmark.py`: Uçtan uca doğruluk, güvenlik (CSRF/auth/422), koridor/araç sınıfı, gecikme (p50/p95/p99) ve eşzamanlılık testi.

## Kullanım (Veri dizinini Git dışında tutun)

```powershell
# 1. İmajı derle
docker build -f infrastructure/valhalla/Dockerfile -t freightos/valhalla-gateway:3.9.3 .

# 2. Sürümlü veri seti oluştur (Marmara örneği)
docker run --rm -v "D:/FreightOS-valhalla-data:/data" freightos/valhalla-gateway:3.9.3 `
  python /app/build_dataset.py build `
    --data-root /data `
    --source-pbf /data/downloads/turkey-latest.osm.pbf `
    --md5-file /data/downloads/turkey-latest.osm.pbf.md5 `
    --region marmara `
    --concurrency 2 `
    --activate

# 3. Loopback üzerinde başlat
$env:VALHALLA_HOST_DATA_DIR = "D:/FreightOS-valhalla-data"
docker compose -f infrastructure/valhalla/compose.valhalla.yaml up -d --wait

# 4. Geri alma (rollback)
docker run --rm -v "D:/FreightOS-valhalla-data:/data" freightos/valhalla-gateway:3.9.3 `
  python /app/build_dataset.py rollback --data-root /data
```

## API Entegrasyonu

```ini
ROUTING_PRIMARY_PROVIDER=CUSTOM
CUSTOM_ROUTING_BASE_URL=http://127.0.0.1:8077
CUSTOM_ROUTING_API_KEY=<opsiyonel-gizli-anahtar>
ROUTING_ALLOW_FIXTURE=false
```

## Lisans ve Sınırlar

- Motor: **Valhalla 3.9.3** (MIT)
- Harita verisi: **© OpenStreetMap contributors**, **ODbL 1.0** (üretim dağıtımı öncesi hukuki inceleme ve atıf zorunludur).
- HGS/köprü geçiş ücretleri Valhalla tile'larına gömülü değildir; harici tarife arşivi olmadan `tollEvents: []` ve `TOLL_COVERAGE_INCOMPLETE` döner (asla `0` sayılmaz).
- Kuş uçuşu / Haversine yedekleme yoktur; kapsam dışı veya kısıtlanan rotalar HTTP `422` ile reddedilir.
- Canlı trafik dahil değildir; statik OSM hız hiyerarşisi kullanılır.
