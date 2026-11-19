import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

const MIN_MUESTRA = 5;
const VELOCIDAD_PARADA_KMH = 2;

/** Distancia en metros entre dos coordenadas (Haversine). */
function distanciaMetros(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function clasificarTendencia(pendienteKmhMin: number | null): string {
  if (pendienteKmhMin === null) return 'sin_datos';
  if (pendienteKmhMin > 0.5) return 'acelerando';
  if (pendienteKmhMin < -0.5) return 'frenando';
  return 'estable';
}

/**
 * Analítica avanzada basada en regresión lineal por mínimos cuadrados,
 * calculada dentro de PostgreSQL con regr_slope / regr_intercept / regr_r2.
 *
 * Se aplica a dos series temporales por chofer:
 *   - velocidad vs. tiempo  -> tendencia y tiempo estimado hasta la parada.
 *   - latitud/longitud vs. tiempo -> predicción de la próxima posición.
 */
@Injectable()
export class AnaliticaService {
  constructor(private readonly db: DatabaseService) {}

  async regresionChofer(
    choferId: string,
    ventana = 60,
    horizonte = 30,
  ): Promise<any> {
    const n = Math.min(Math.max(Number(ventana) || 60, MIN_MUESTRA), 600);
    const h = Math.min(Math.max(Number(horizonte) || 30, 5), 300);

    const sql = `
      WITH base AS (
        SELECT velocidad_kmh, latitud, longitud, timestamp_evento,
               EXTRACT(EPOCH FROM timestamp_evento) AS te
        FROM puntos_gps
        WHERE chofer_id = $1
        ORDER BY timestamp_evento DESC
        LIMIT $2
      ), rel AS (
        SELECT *, te - (SELECT MIN(te) FROM base) AS t
        FROM base
      )
      SELECT
        COUNT(*)::int AS muestra,
        MIN(timestamp_evento) AS desde,
        MAX(timestamp_evento) AS hasta,
        MAX(te) AS te_max,
        MAX(t) AS t_max,
        regr_slope(velocidad_kmh, t) AS vel_pendiente_seg,
        regr_intercept(velocidad_kmh, t) AS vel_intercepto,
        regr_r2(velocidad_kmh, t) AS vel_r2,
        regr_slope(latitud, t) AS lat_pendiente,
        regr_intercept(latitud, t) AS lat_intercepto,
        regr_r2(latitud, t) AS lat_r2,
        regr_slope(longitud, t) AS lon_pendiente,
        regr_intercept(longitud, t) AS lon_intercepto,
        regr_r2(longitud, t) AS lon_r2,
        (ARRAY_AGG(velocidad_kmh ORDER BY timestamp_evento DESC))[1] AS vel_actual,
        (ARRAY_AGG(latitud ORDER BY timestamp_evento DESC))[1] AS lat_actual,
        (ARRAY_AGG(longitud ORDER BY timestamp_evento DESC))[1] AS lon_actual
      FROM rel
    `;

    const r = await this.db.pool.query(sql, [choferId, n]);
    const row = r.rows[0] ?? {};
    const muestra = Number(row.muestra ?? 0);

    if (muestra < 2) {
      return {
        choferId,
        suficiente: false,
        muestra,
        mensaje:
          'Se necesitan al menos 2 puntos GPS del chofer para ajustar la regresión.',
      };
    }

    const num = (v: any): number | null =>
      v === null || v === undefined ? null : Number(v);

    const velActual = num(row.vel_actual) ?? 0;
    const velPendienteSeg = num(row.vel_pendiente_seg);
    const velR2 = num(row.vel_r2);
    const pendienteKmhMin =
      velPendienteSeg === null ? null : velPendienteSeg * 60;

    // Tiempo estimado hasta detenerse: (0 - v_actual) / pendiente
    let paradaEstimadaSeg: number | null = null;
    if (velActual <= VELOCIDAD_PARADA_KMH && muestra >= MIN_MUESTRA) {
      paradaEstimadaSeg = 0;
    } else if (
      velPendienteSeg !== null &&
      velPendienteSeg < 0 &&
      (velR2 ?? 0) >= 0.25
    ) {
      paradaEstimadaSeg = Math.max(
        0,
        Math.round((VELOCIDAD_PARADA_KMH - velActual) / velPendienteSeg),
      );
    }

    const latActual = num(row.lat_actual);
    const lonActual = num(row.lon_actual);
    const tMax = num(row.t_max) ?? 0;
    const latPendiente = num(row.lat_pendiente);
    const latIntercepto = num(row.lat_intercepto);
    const lonPendiente = num(row.lon_pendiente);
    const lonIntercepto = num(row.lon_intercepto);

    const puedePredecir =
      latActual !== null &&
      lonActual !== null &&
      latPendiente !== null &&
      latIntercepto !== null &&
      lonPendiente !== null &&
      lonIntercepto !== null;

    const latPredicha = puedePredecir
      ? latIntercepto + latPendiente * (tMax + h)
      : null;
    const lonPredicha = puedePredecir
      ? lonIntercepto + lonPendiente * (tMax + h)
      : null;

    const desplazamiento =
      puedePredecir && latPredicha !== null && lonPredicha !== null
        ? Math.round(
            distanciaMetros(latActual, lonActual, latPredicha, lonPredicha),
          )
        : null;

    const latR2 = num(row.lat_r2);
    const lonR2 = num(row.lon_r2);

    return {
      choferId,
      suficiente: muestra >= MIN_MUESTRA,
      muestra,
      desde: row.desde,
      hasta: row.hasta,
      ventanaSegundos: Math.round(tMax),
      velocidad: {
        actualKmh: Number(velActual.toFixed(2)),
        pendienteKmhPorMin:
          pendienteKmhMin === null
            ? null
            : Number(pendienteKmhMin.toFixed(3)),
        r2: velR2 === null ? null : Number(velR2.toFixed(4)),
        tendencia: clasificarTendencia(pendienteKmhMin),
        paradaEstimadaSeg,
        confiable: muestra >= MIN_MUESTRA && (velR2 ?? 0) >= 0.5,
      },
      posicion: {
        horizonteSegundos: h,
        actual: puedePredecir ? { lat: latActual, lon: lonActual } : null,
        predicha: puedePredecir ? { lat: latPredicha, lon: lonPredicha } : null,
        desplazamientoMetros: desplazamiento,
        r2:
          latR2 === null || lonR2 === null
            ? null
            : Number(Math.min(latR2, lonR2).toFixed(4)),
        confiable:
          muestra >= MIN_MUESTRA &&
          (latR2 ?? 0) >= 0.5 &&
          (lonR2 ?? 0) >= 0.5,
      },
    };
  }

  /** Tendencia de velocidad de todos los choferes activos. */
  async tendencias(minutos = 60, minMuestra = MIN_MUESTRA): Promise<any[]> {
    const mins = Math.min(Math.max(Number(minutos) || 60, 5), 1440);
    const minM = Math.min(Math.max(Number(minMuestra) || MIN_MUESTRA, 2), 100);

    const sql = `
      WITH base AS (
        SELECT chofer_id, velocidad_kmh, timestamp_evento,
               EXTRACT(EPOCH FROM timestamp_evento) AS te
        FROM puntos_gps
        WHERE timestamp_evento >= now() - make_interval(mins => $1::int)
      ), rel AS (
        SELECT chofer_id, velocidad_kmh, timestamp_evento,
               te - MIN(te) OVER (PARTITION BY chofer_id) AS t
        FROM base
      )
      SELECT chofer_id,
             COUNT(*)::int AS muestra,
             MAX(timestamp_evento) AS ultimo_punto,
             (ARRAY_AGG(velocidad_kmh ORDER BY timestamp_evento DESC))[1]
               AS velocidad_actual,
             ROUND((regr_slope(velocidad_kmh, t) * 60)::numeric, 3)
               AS pendiente_kmh_min,
             ROUND(regr_r2(velocidad_kmh, t)::numeric, 4) AS r2
      FROM rel
      GROUP BY chofer_id
      HAVING COUNT(*) >= $2
      ORDER BY pendiente_kmh_min ASC NULLS LAST
      LIMIT 200
    `;

    const r = await this.db.pool.query(sql, [mins, minM]);
    return r.rows.map((row) => {
      const pendiente =
        row.pendiente_kmh_min === null ? null : Number(row.pendiente_kmh_min);
      const r2 = row.r2 === null ? null : Number(row.r2);
      return {
        chofer_id: row.chofer_id,
        muestra: Number(row.muestra),
        ultimo_punto: row.ultimo_punto,
        velocidad_actual:
          row.velocidad_actual === null ? null : Number(row.velocidad_actual),
        pendiente_kmh_min: pendiente,
        r2,
        tendencia: clasificarTendencia(pendiente),
        confiable: Number(row.muestra) >= MIN_MUESTRA && (r2 ?? 0) >= 0.5,
      };
    });
  }
}
