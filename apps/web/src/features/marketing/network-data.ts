export const cities = [
  { name: 'Rotterdam', lon: 4.4792, lat: 51.9225 },
  { name: 'Hamburg', lon: 9.9937, lat: 53.5511 },
  { name: 'Warszawa', lon: 21.0122, lat: 52.2297 },
  { name: 'Lyon', lon: 4.8357, lat: 45.764 },
  { name: 'Milano', lon: 9.19, lat: 45.4642 },
  { name: 'Wien', lon: 16.3738, lat: 48.2082 },
  { name: 'București', lon: 26.1025, lat: 44.4268 },
  { name: 'İstanbul', lon: 28.9784, lat: 41.0082 },
  { name: 'Ankara', lon: 32.8597, lat: 39.9334 },
] as const;

export const corridors = [[0, 1], [0, 3], [1, 2], [2, 5], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8]] as const;

export function project(city: typeof cities[number]) {
  return { x: (city.lon + 16) / 61 * 100, y: (63 - city.lat) / 29 * 100 };
}
