/**
 * Real-coordinate Türkiye national outer envelope check (beyond rectangular bounding box).
 * Excludes neighboring-country land/sea corners that fall inside the rectangular [25.5, 35.8, 44.9, 42.2] bbox
 * (e.g. Bulgaria, Greece, Thessaloniki, Syria, Northern Iraq, Georgia/Batumi, Armenia).
 *
 * NOTE: Used strictly for coverage admission gating — NEVER for routing, distance, empty-km, or CPIE math.
 */
export const TURKEY_OUTER_BBOX: [number, number, number, number] = [25.5, 35.8, 44.9, 42.2];

// Conservative outer polygon of Türkiye (including Gökçeada, Bozcaada, Thrace, Hatay, Kars/Iğdır/Hakkâri)
// in [lng, lat] order — excludes Sofia/Plovdiv/Alexandroupoli/Thessaloniki/Rhodes/Batumi/Aleppo/Mosul/Yerevan.
const TURKEY_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [26.02, 40.15], // Gökçeada / west Aegean
  [26.00, 39.80], // Bozcaada / west Çanakkale
  [26.20, 39.40], // Ayvacık
  [26.65, 39.15], // Dikili / Lesvos channel
  [26.22, 38.30], // Çeşme
  [27.15, 37.00], // Bodrum
  [27.55, 36.68], // Datça
  [28.25, 36.65], // Marmaris
  [29.10, 36.50], // Fethiye / Kaş
  [29.60, 36.12], // Kaş
  [30.40, 36.18], // Kumluca
  [30.90, 36.75], // Antalya
  [32.10, 36.42], // Alanya
  [32.85, 36.02], // Anamur
  [33.95, 36.15], // Silifke
  [34.65, 36.72], // Mersin
  [35.40, 36.60], // Adana coast
  [35.85, 36.05], // Samandağ / Hatay south
  [36.25, 35.85], // Yayladağı
  [36.65, 36.20], // Reyhanlı east
  [36.70, 36.78], // Kilis west
  [37.15, 36.65], // Kilis / Gaziantep south
  [38.05, 36.80], // Birecik / Şanlıurfa south
  [39.00, 36.68], // Akçakale
  [40.10, 36.78], // Ceylanpınar
  [41.25, 37.02], // Nusaybin / Cizre
  [42.25, 37.08], // Silopi
  [43.45, 37.12], // Çukurca / Hakkâri south
  [44.82, 37.15], // Şemdinli / Esendere south-east
  [44.86, 39.75], // Iğdır / Aralık east
  [44.45, 40.05], // Kars east
  [43.65, 40.75], // Ardahan / Akyaka
  [42.75, 41.58], // Posof / Hopa
  [41.55, 41.55], // Artvin / Sarp (excludes Batumi at 41.61, 41.63)
  [40.95, 41.22], // Rize
  [39.75, 41.08], // Trabzon
  [38.40, 41.02], // Giresun
  [37.35, 41.18], // Ordu
  [36.35, 41.38], // Samsun
  [35.15, 42.08], // Sinop
  [33.75, 42.05], // Kastamonu / İnebolu
  [32.35, 41.80], // Bartın
  [31.40, 41.35], // Zonguldak / Karadeniz Ereğli
  [30.25, 41.28], // Sakarya / Karasu
  [29.10, 41.30], // İstanbul north
  [28.05, 41.88], // Kırklareli / İğneada
  [27.95, 42.00], // Dereköy / BG border
  [27.15, 41.98], // Kırklareli north
  [26.35, 41.72], // Kapıkule / Edirne north (excludes Svilengrad 41.77, 26.20)
  [26.22, 41.40], // Edirne / Meriç west
  [26.05, 40.72], // İpsala / Enez
  [26.02, 40.15],
];

export function isInsideTurkeyPolygon(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (
    lng < TURKEY_OUTER_BBOX[0]
    || lng > TURKEY_OUTER_BBOX[2]
    || lat < TURKEY_OUTER_BBOX[1]
    || lat > TURKEY_OUTER_BBOX[3]
  ) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = TURKEY_POLYGON.length - 1; i < TURKEY_POLYGON.length; j = i++) {
    const [xi, yi] = TURKEY_POLYGON[i];
    const [xj, yj] = TURKEY_POLYGON[j];
    const intersects = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}
