/** Grid locator (Maidenhead) e cálculo de distância/rumo. */

const RAD = Math.PI / 180;
const EARTH_KM = 6371;

export function isGrid(g: string | undefined): boolean {
  return !!g && /^[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2})?)?$/i.test(g.trim());
}

/** Centro do quadrado do grid em graus (lat, lon com leste positivo). */
export function gridToLatLon(grid: string): { lat: number; lon: number } | undefined {
  const g = grid.trim().toUpperCase();
  if (!isGrid(g)) return undefined;
  let lon = (g.charCodeAt(0) - 65) * 20 - 180;
  let lat = (g.charCodeAt(1) - 65) * 10 - 90;
  lon += Number(g[2]) * 2;
  lat += Number(g[3]);
  let w = 2;
  let h = 1;
  if (g.length >= 6) {
    w = 2 / 24;
    h = 1 / 24;
    lon += (g.charCodeAt(4) - 65) * w;
    lat += (g.charCodeAt(5) - 65) * h;
  }
  if (g.length >= 8) {
    w = w / 10;
    h = h / 10;
    lon += Number(g[6]) * w;
    lat += Number(g[7]) * h;
  }
  return { lat: lat + h / 2, lon: lon + w / 2 };
}

export function latLonToGrid(lat: number, lon: number, chars = 6): string {
  // +180° e −180° são o mesmo meridiano; o polo norte fica no último quadrado
  let x = (((lon + 180) % 360) + 360) % 360;
  let y = Math.min(Math.max(lat + 90, 0), 180 - 1e-9);
  let s = String.fromCharCode(65 + Math.floor(x / 20)) + String.fromCharCode(65 + Math.floor(y / 10));
  x %= 20;
  y %= 10;
  s += Math.floor(x / 2).toString() + Math.floor(y).toString();
  if (chars >= 6) {
    x = (x % 2) * 12;
    y = (y % 1) * 24;
    s += String.fromCharCode(97 + Math.floor(x)) + String.fromCharCode(97 + Math.floor(y));
  }
  return s.slice(0, 4).toUpperCase() + s.slice(4);
}

/** Distância em km pelo grande círculo. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rumo (azimute) de a para b, em graus a partir do norte. */
export function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const φ1 = a.lat * RAD;
  const φ2 = b.lat * RAD;
  const Δλ = (b.lon - a.lon) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
