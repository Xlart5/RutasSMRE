/** Tipos y colores de los mapas de puntos (sin Leaflet: se pueden usar en SSR). */
export type PuntoMapa = {
  id: string;
  lat: number;
  lon: number;
  color: string;
  titulo: string;
  detalle?: string;
};

export const COLOR_ESTADO_NOTARIO: Record<string, string> = {
  registrado: '#64748b',
  app_vinculada: '#1d4ed8',
  asignado: '#a8861c',
  activo: '#15803d',
  finalizado: '#0e7490',
};

export const COLOR_ESTADO_RECINTO: Record<string, string> = {
  pendiente: '#64748b',
  habilitado: '#15803d',
  observado: '#d97706',
  depurado: '#b91c1c',
};

export type LineaMapa = {
  id: string;
  desde: [number, number];
  hasta: [number, number];
  color: string;
  titulo: string;
  detalle?: string;
  /** Puntos intermedios (paradas de un recorrido). */
  via?: [number, number][];
  /** Trazado por calles; sin él se une desde → via → hasta en línea recta. */
  trazo?: [number, number][];
};

/** Color distinto para cada recorrido (ángulo dorado sobre el círculo de tonos). */
export function colorRuta(i: number): string {
  return `hsl(${Math.round((i * 137.508) % 360)}, 70%, 45%)`;
}

/** Color de una línea domicilio → recinto según la distancia. */
export function colorDistancia(km: number): string {
  if (km < 10) return '#15803d';
  if (km < 30) return '#d97706';
  return '#b91c1c';
}
