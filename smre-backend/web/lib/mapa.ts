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
