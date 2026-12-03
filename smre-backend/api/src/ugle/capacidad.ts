/**
 * Cuántas maletas electorales entran en un vehículo. Código puro, lo usan la
 * UGLE (fase 4) y el ruteo (fase 5).
 *
 *  - Por volumen: espacio de carga × aprovechamiento ÷ volumen de una maleta.
 *    Es la capacidad que se muestra y la que usa el ruteo.
 *  - Por peso (informativo): (carga útil − todos los asientos ocupados ×
 *    peso por persona) ÷ peso de una maleta. No limita aquí porque los
 *    pasajeros reales se conocen recién al armar la ruta (fase 5), que
 *    controla el peso con los notarios que efectivamente viajan.
 *  - La maleta debe caber físicamente en el espacio de carga (se prueba
 *    girándola: se comparan las medidas ordenadas de mayor a menor).
 *  - Si la UGLE registró una capacidad manual, esa manda.
 */
export type ConfigCarga = {
  /** Largo, ancho y alto de la maleta en cm. */
  maleta: [number, number, number];
  pesoMaletaKg: number;
  aprovechamiento: number;
  pesoPersonaKg: number;
};

export type DatosCarga = {
  asientos: number | string | null;
  volumen_carga_l: number | string | null;
  carga_max_kg?: number | string | null;
  carga_largo_cm?: number | string | null;
  carga_ancho_cm?: number | string | null;
  carga_alto_cm?: number | string | null;
  capacidad_maletas?: number | string | null;
};

export type Capacidad = {
  maletas: number;
  porVolumen: number;
  porPeso: number | null;
  cabeMaleta: boolean;
  manual: boolean;
};

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

export function capacidadMaletas(v: DatosCarga, cfg: ConfigCarga): Capacidad {
  const [ml, ma, mh] = cfg.maleta;
  const volMaletaL = (ml * ma * mh) / 1000;
  const porVolumen = Math.floor(((num(v.volumen_carga_l) ?? 0) * cfg.aprovechamiento) / volMaletaL);

  const cargaMax = num(v.carga_max_kg);
  const porPeso =
    cargaMax === null
      ? null
      : Math.max(0, Math.floor((cargaMax - (num(v.asientos) ?? 0) * cfg.pesoPersonaKg) / cfg.pesoMaletaKg));

  const dims = [num(v.carga_largo_cm), num(v.carga_ancho_cm), num(v.carga_alto_cm)];
  let cabeMaleta = true;
  if (dims.every((d) => d !== null && d > 0)) {
    const espacio = (dims as number[]).sort((a, b) => b - a);
    const maleta = [ml, ma, mh].sort((a, b) => b - a);
    cabeMaleta = maleta.every((m, i) => m <= espacio[i]);
  }

  const manual = num(v.capacidad_maletas);
  const estimada = cabeMaleta ? porVolumen : 0;
  return {
    maletas: manual ?? estimada,
    porVolumen,
    porPeso,
    cabeMaleta,
    manual: manual !== null,
  };
}
