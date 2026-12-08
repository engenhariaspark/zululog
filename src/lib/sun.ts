/** Posição do Sol e caminho do círculo máximo, para o mapa e a linha cinza. */

const RAD = Math.PI / 180;

/** Ponto onde o Sol está a pino agora (lat, lon em graus; leste positivo). */
export function subsolar(date: Date): { lat: number; lon: number } {
  // algoritmo do Almanaque Náutico simplificado (erro < 0,1°)
  const d = date.getTime() / 86_400_000 - 10957.5; // dias desde J2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const decl = Math.asin(Math.sin(e) * Math.sin(L)) / RAD;
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  let lon = ra - gmst * 15;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return { lat: decl, lon };
}

/** Altura do Sol (graus) num ponto, dado o ponto subsolar. */
export function sunAltitude(lat: number, lon: number, sun: { lat: number; lon: number }): number {
  const s =
    Math.sin(lat * RAD) * Math.sin(sun.lat * RAD) + Math.cos(lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((lon - sun.lon) * RAD);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}

/** Pontos do círculo máximo entre a e b (para desenhar o caminho curto). */
export function greatCircle(a: { lat: number; lon: number }, b: { lat: number; lon: number }, n = 96): { lat: number; lon: number }[] {
  const φ1 = a.lat * RAD,
    λ1 = a.lon * RAD,
    φ2 = b.lat * RAD,
    λ2 = b.lon * RAD;
  const dd =
    2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2));
  if (dd < 1e-9) return [a, b];
  const out: { lat: number; lon: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * dd) / Math.sin(dd);
    const B = Math.sin(f * dd) / Math.sin(dd);
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);
    out.push({ lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: Math.atan2(y, x) / RAD });
  }
  return out;
}

/**
 * Nascer e pôr do Sol (UTC, minutos desde 0h do dia) num ponto, no dia de `date`.
 * null quando o Sol não nasce ou não se põe (regiões polares).
 */
export function sunTimes(lat: number, lon: number, date: Date): { rise: number; set: number } | null {
  const noon = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12);
  const d = noon / 86_400_000 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const decl = Math.asin(Math.sin(e) * Math.sin(L));
  // equação do tempo em minutos
  let eot = (q - ra) % 360;
  if (eot > 180) eot -= 360;
  if (eot < -180) eot += 360;
  eot *= 4;
  const φ = lat * RAD;
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(φ) * Math.sin(decl)) / (Math.cos(φ) * Math.cos(decl));
  if (cosH > 1 || cosH < -1) return null;
  const h = (Math.acos(cosH) / RAD) * 4; // minutos
  const solarNoon = 720 - lon * 4 - eot;
  const wrap = (m: number) => ((Math.round(m) % 1440) + 1440) % 1440;
  return { rise: wrap(solarNoon - h), set: wrap(solarNoon + h) };
}

/** Minutos desde 0h UTC → "HH:MM". */
export function fmtMinutes(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
