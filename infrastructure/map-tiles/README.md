# FreightOS Self-Hosted Vector Map Tiles Pipeline (MAP-01)

Reproducible OpenStreetMap → PMTiles vector tile pipeline built on **Planetiler 0.12.0** (Apache-2.0) and **osmium-tool**, using the **OpenMapTiles** vector tile schema (CC-BY-4.0) and **© OpenStreetMap contributors** data (ODbL-1.0).

> Note: Vector **rendering** tiles (`.pmtiles`) and **Valhalla routing** tiles (`infrastructure/valhalla/`) are intentionally separate datasets derived from the same verified Geofabrik Turkey OSM PBF.

## Data Location (Git-Excluded)

Store raw extracts, Planetiler cache, and generated `.pmtiles` archives **outside Git**, e.g. `D:/FreightOS-map-data/`:

```text
D:/FreightOS-map-data/
  active.json
  previous.json
  extracts/duzce-sakarya.osm.pbf
  planetiler-cache/sources/
  datasets/
    duzce-sakarya-omt-a1a01197/
      duzce-sakarya.pmtiles
      manifest.json
```

## Reproducible Build

### 1. Düzce – Sakarya Demo Corridor (`z0–z15`)

Reuses the verified Geofabrik Turkey PBF from `D:/FreightOS-valhalla-data/downloads/`:

```powershell
python infrastructure/map-tiles/build_vector_tiles.py build `
  --data-root "D:/FreightOS-map-data" `
  --source-pbf "D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf" `
  --md5-file "D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf.md5" `
  --region duzce-sakarya `
  --max-zoom 15 `
  --java-heap 2g `
  --download-sources `
  --activate
```

### 2. Expand to Marmara or All Turkey (Reproducible, Zero Duplicate Downloads)

Reuse the **already verified** `D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf` and `.md5` (no re-download required). Notice clipping directly from `turkey-latest.osm.pbf` prevents border node truncation warnings on the eastern edge (`31.50°E`).

```powershell
# Marmara corridor (z0-z14, ~180 MiB PBF input, builds in ~2-4 min on 4 GB heap)
python infrastructure/map-tiles/build_vector_tiles.py build `
  --data-root "D:/FreightOS-map-data" `
  --source-pbf "D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf" `
  --md5-file "D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf.md5" `
  --region marmara `
  --max-zoom 14 `
  --java-heap 3g `
  --download-sources

# Activate atomically after verifying manifest.json (keeps previous.json for rollback)
python infrastructure/map-tiles/build_vector_tiles.py activate `
  --data-root "D:/FreightOS-map-data" `
  --dataset-id marmara-omt-a1a01197

# Full Turkey (z0-z14; run ONLY on a host with 8+ GB free RAM & 20+ GB free disk)
python infrastructure/map-tiles/build_vector_tiles.py build `
  --data-root "D:/FreightOS-map-data" `
  --source-pbf "D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf" `
  --md5-file "D:/FreightOS-valhalla-data/downloads/turkey-latest.osm.pbf.md5" `
  --region turkey `
  --max-zoom 14 `
  --java-heap 6g `
  --download-sources

# Verify health endpoint & Range support after activation
curl -s http://127.0.0.1:3000/api/map-tiles/health
curl -s -I -H "Range: bytes=0-127" http://127.0.0.1:3000/api/map-tiles/active.pmtiles
```

> **Resource note:** Do not run full-country builds unnecessarily during routine UI/routing development. Keep `duzce-sakarya-omt-a1a01197` active locally for fast CI/demo cycles and build `marmara` / `turkey` only when expanding geographic coverage.

### 3. Atomic Rollback

```powershell
python infrastructure/map-tiles/build_vector_tiles.py rollback --data-root "D:/FreightOS-map-data"
```

## Serving via HTTP Range Requests

- **Local Development (`http://localhost:3000`):** Served same-origin by `apps/web/src/app/api/map-tiles/[file]/route.ts` (`GET`/`HEAD`, `Range: bytes=...`, `206 Partial Content`, `ETag`, `304`, strict filename allowlist). Health check: `GET /api/map-tiles/health`.
- **Production (Caddy / Nginx / S3 / Cloudflare R2):** Point `NEXT_PUBLIC_PMTILES_URL` to your self-hosted Range-enabled URL (e.g. `https://tiles.example.com/duzce-sakarya.pmtiles`):

```caddyfile
tiles.example.com {
  root * /srv/freightos-map-data/datasets/active
  header Access-Control-Allow-Origin "https://app.example.com"
  header Access-Control-Expose-Headers "Content-Length, Content-Range, ETag"
  header Cache-Control "public, max-age=86400"
  file_server
}
```

## Self-Hosted Turkish Glyph Fonts

`apps/web/public/map-fonts/` stores SIL OFL **Noto Sans Regular** and **Noto Sans Medium** PBF glyph ranges (`0-255`, `256-511`, `512-767`, `8192-8447`) from `protomaps/basemaps-assets` so Turkish labels (`İ, ı, Ş, ş, Ğ, ğ, Ü, ü, Ö, ö, Ç, ç`) render offline with zero external CDN requests.

## Attribution & Licensing

- Map data: **© OpenStreetMap contributors** (ODbL-1.0)
- Vector tile schema: **© OpenMapTiles** (CC-BY-4.0)
- Generator: **Planetiler** (Apache-2.0)
- Client protocol: **pmtiles** (BSD-3-Clause)
- Renderer: **MapLibre GL JS** (BSD-3-Clause)
- 3D vehicle layer: **Three.js** (MIT)
- Routing engine: **Valhalla 3.9.3** (MIT)
