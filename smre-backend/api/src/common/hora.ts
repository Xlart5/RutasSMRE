/**
 * Hora de los datos que envían los celulares.
 *
 * El GPS y los escaneos se guardan primero en el teléfono y pueden llegar
 * horas después (zonas sin señal), así que su hora la pone el celular. Si el
 * reloj del celular está mal, esa hora también: un reloj adelantado deja puntos
 * "en el futuro" que congelan la posición del notario en el mapa, y uno
 * atrasado desordena la cronología y la cadena de custodia.
 *
 * Por eso cada envío lleva la cabecera `X-Hora-Dispositivo` con la hora del
 * celular al momento de enviar. La diferencia con la hora del servidor es el
 * desfase de su reloj, y se suma a la hora de cada dato del envío.
 */

/** Cabecera con la hora del celular (milisegundos Unix) al momento del envío. */
export const CABECERA_HORA = 'x-hora-dispositivo';

/** Desfase que se ignora: cubre la latencia de red y subidas de fotos lentas. */
export const DESFASE_TOLERADO_MS = 2 * 60_000;

/** Un dato con hora más adelantada que esto respecto al servidor se descarta. */
export const FUTURO_MAX_MS = 2 * 60_000;

/** Antigüedad máxima aceptada: el celular guarda los datos 7 días. */
export const ANTIGUEDAD_MAX_MS = 7 * 24 * 60 * 60_000;
/** Los escaneos de maletas sin señal se aceptan con hasta 24 horas de antigüedad. */
export const ANTIGUEDAD_MAX_MALETA_MS = 24 * 60 * 60_000;

/** Desfase a partir del cual se avisa al centro de monitoreo. */
export const DESFASE_ALERTA_MS = 5 * 60_000;

/**
 * Desfase del reloj del celular (servidor − celular), en milisegundos.
 * Devuelve 0 si no envió la cabecera (versiones anteriores de la app) o si el
 * desfase es pequeño.
 */
export function desfaseReloj(req: any, ahora = Date.now()): number {
  const crudo = req?.headers?.[CABECERA_HORA];
  const valor = Number(Array.isArray(crudo) ? crudo[0] : crudo);
  if (!Number.isFinite(valor) || valor <= 0) return 0;
  const desfase = ahora - valor;
  return Math.abs(desfase) <= DESFASE_TOLERADO_MS ? 0 : desfase;
}

export type HoraValidada = {
  ok: boolean;
  /** Hora corregida (solo si ok). */
  hora?: Date;
  corregida?: boolean;
  /** Por qué se rechazó (solo si no ok). */
  motivo?: 'hora_invalida' | 'hora_futura' | 'hora_antigua';
};

/** Corrige la hora de un dato con el desfase del celular y comprueba que sea creíble. */
export function validarHora(
  horaCelular: string | number | Date | null | undefined,
  desfaseMs: number,
  ahora = Date.now(),
  antiguedadMaxMs = ANTIGUEDAD_MAX_MS,
): HoraValidada {
  const base =
    horaCelular instanceof Date ? horaCelular.getTime()
      : typeof horaCelular === 'number' ? horaCelular
        : typeof horaCelular === 'string' && /^\d+$/.test(horaCelular.trim()) ? Number(horaCelular)
          : typeof horaCelular === 'string' ? Date.parse(horaCelular)
            : NaN;
  if (!Number.isFinite(base)) return { ok: false, motivo: 'hora_invalida' };
  const hora = base + desfaseMs;
  if (hora > ahora + FUTURO_MAX_MS) return { ok: false, motivo: 'hora_futura' };
  if (hora < ahora - antiguedadMaxMs) return { ok: false, motivo: 'hora_antigua' };
  return { ok: true, hora: new Date(hora), corregida: desfaseMs !== 0 };
}
