/** Tipos y colores compartidos entre la página de notarios y su mapa (sin Leaflet). */
export type PuntoNotario = {
  id: string;
  nombre: string;
  ci: string;
  lat: number;
  lon: number;
  estado: string;
  provincia?: string | null;
  municipio?: string | null;
  app: boolean;
};

export const COLOR_ESTADO: Record<string, string> = {
  registrado: '#64748b',
  app_vinculada: '#1d4ed8',
  asignado: '#a8861c',
  activo: '#15803d',
  finalizado: '#0e7490',
};
