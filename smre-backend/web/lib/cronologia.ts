/** Tipos y utilidades de la cronología (sin Leaflet: se pueden usar en SSR). */

/** [lat, lon, ts] */
export type PuntoRecorrido = [number, number, number];

/** Posición interpolada en el instante t (y cuántos puntos ya se recorrieron). */
export function posicionEn(rec: PuntoRecorrido[], t: number): { lat: number; lon: number; hasta: number } | null {
  if (!rec.length) return null;
  if (t <= rec[0][2]) return { lat: rec[0][0], lon: rec[0][1], hasta: 0 };
  for (let i = 1; i < rec.length; i++) {
    if (t <= rec[i][2]) {
      const [a, b] = [rec[i - 1], rec[i]];
      const f = b[2] === a[2] ? 1 : (t - a[2]) / (b[2] - a[2]);
      return { lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, hasta: i - 1 };
    }
  }
  const u = rec[rec.length - 1];
  return { lat: u[0], lon: u[1], hasta: rec.length - 1 };
}

export const horaBo = (ms: number) =>
  new Date(ms).toLocaleTimeString('es-BO', { timeZone: 'America/La_Paz', hour: '2-digit', minute: '2-digit' });

export const duracion = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};
