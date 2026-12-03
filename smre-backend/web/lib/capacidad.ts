/**
 * Copia en el navegador del cálculo de la API (api/src/ugle/capacidad.ts)
 * para mostrar la capacidad estimada mientras se llena el formulario.
 */
export type ConfigCarga = {
  maleta: [number, number, number];
  pesoMaletaKg: number;
  aprovechamiento: number;
  pesoPersonaKg: number;
};

export function estimarMaletas(
  v: { asientos?: number; volumen?: number; cargaMax?: number; dims?: Array<number | undefined> },
  cfg: ConfigCarga,
) {
  const [ml, ma, mh] = cfg.maleta;
  const porVolumen = Math.floor(((v.volumen ?? 0) * cfg.aprovechamiento) / ((ml * ma * mh) / 1000));
  const porPeso =
    v.cargaMax == null ? null : Math.max(0, Math.floor((v.cargaMax - (v.asientos ?? 0) * cfg.pesoPersonaKg) / cfg.pesoMaletaKg));
  let cabe = true;
  if (v.dims && v.dims.every((d) => d != null && d > 0)) {
    const espacio = (v.dims as number[]).slice().sort((a, b) => b - a);
    cabe = [ml, ma, mh].sort((a, b) => b - a).every((m, i) => m <= espacio[i]);
  }
  // Igual que la API: el peso es informativo (los pasajeros reales se ven en las rutas).
  return { maletas: cabe ? porVolumen : 0, porVolumen, porPeso, cabe };
}

/** Búsqueda difusa: todas las palabras deben aparecer (sin tildes ni mayúsculas). */
export function coincide(texto: string, consulta: string): number {
  const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const t = norm(texto);
  const palabras = norm(consulta).split(/[^a-z0-9]+/).filter(Boolean);
  if (!palabras.length) return 1;
  let puntaje = 0;
  for (const p of palabras) {
    const i = t.indexOf(p);
    if (i < 0) return 0;
    puntaje += i === 0 || t[i - 1] === ' ' ? 2 : 1;
  }
  return puntaje;
}
