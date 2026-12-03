/**
 * Condiciones que el notario revisa en el recinto. La API las sirve a la app
 * (GET /recintos/checklist) para que exista una sola lista.
 */
export const CHECKLIST_RECINTO = [
  { clave: 'energia_electrica', texto: 'Energía eléctrica disponible' },
  { clave: 'agua_banos', texto: 'Agua y baños habilitados' },
  { clave: 'aulas_suficientes', texto: 'Aulas suficientes para todas las mesas' },
  { clave: 'mobiliario', texto: 'Mesas y sillas disponibles' },
  { clave: 'iluminacion', texto: 'Iluminación adecuada' },
  { clave: 'acceso_vehicular', texto: 'Acceso vehicular para entregar las maletas' },
  { clave: 'custodia_segura', texto: 'Ambiente seguro para custodiar las maletas' },
  { clave: 'accesibilidad', texto: 'Accesible para personas con discapacidad' },
] as const;

export const CLAVES_CHECKLIST = new Set<string>(CHECKLIST_RECINTO.map((c) => c.clave));

export const ESTADOS_RECINTO = ['pendiente', 'habilitado', 'observado', 'depurado'] as const;
