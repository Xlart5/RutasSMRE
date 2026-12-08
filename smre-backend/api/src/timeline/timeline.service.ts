import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PuntoConexion, PuntoCrono, resumir, segmentar, simplificar, tramosSinConexion } from './segmentar';

/** Zona horaria del día de la cronología (Bolivia, UTC−4). */
const ZONA = 'America/La_Paz';

const hoyBolivia = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/**
 * Cronología de un celular (notario o responsable): paradas, trayectos,
 * eventos de sus maletas y el recorrido simplificado para reproducirlo.
 */
@Injectable()
export class TimelineService {
  constructor(private readonly db: DatabaseService) {}

  /** Celulares con puntos ese día, para elegir en el panel. */
  async dispositivos(fecha?: string) {
    const dia = this.fecha(fecha);
    const r = await this.db.pool.query(
      `SELECT g.chofer_id, count(*)::int AS puntos, min(g.timestamp_evento) AS inicio, max(g.timestamp_evento) AS fin,
              COALESCE(n.nombres || ' ' || n.apellidos, d.nombre) AS nombre, COALESCE(n.ci, d.carnet) AS ci,
              v.placa
       FROM puntos_gps g
       LEFT JOIN notarios n ON n.chofer_id = g.chofer_id
       LEFT JOIN dispositivos d ON d.chofer_id = g.chofer_id
       LEFT JOIN rutas ru ON ru.id = n.ruta_id
       LEFT JOIN vehiculos v ON v.id = ru.vehiculo_id
       WHERE g.timestamp_evento >= ($1::date::timestamp AT TIME ZONE '${ZONA}')
         AND g.timestamp_evento < (($1::date + 1)::timestamp AT TIME ZONE '${ZONA}')
       GROUP BY g.chofer_id, n.id, d.id, v.placa
       ORDER BY nombre NULLS LAST
       LIMIT 2000`,
      [dia],
    );
    return { fecha: dia, dispositivos: r.rows };
  }

  /** Días (hora de Bolivia) con recorrido de un celular, últimos 90 días. */
  async dias(choferId: string) {
    const r = await this.db.pool.query(
      `SELECT to_char((timestamp_evento AT TIME ZONE '${ZONA}')::date, 'YYYY-MM-DD') AS fecha, count(*)::int AS puntos
       FROM puntos_gps
       WHERE chofer_id = $1 AND timestamp_evento > now() - interval '90 days'
       GROUP BY 1 ORDER BY 1 DESC`,
      [choferId],
    );
    return r.rows;
  }

  async cronologia(choferId: string, fecha?: string) {
    const dia = this.fecha(fecha);
    const desde = `($2::date::timestamp AT TIME ZONE '${ZONA}')`;
    const hasta = `(($2::date + 1)::timestamp AT TIME ZONE '${ZONA}')`;

    const [puntosR, quien] = await Promise.all([
      this.db.pool.query(
        `SELECT latitud AS lat, longitud AS lon, (extract(epoch FROM timestamp_evento) * 1000)::float8 AS ts,
                velocidad_kmh AS "velocidadKmh", precision_metros AS "precisionM",
                conectado, (extract(epoch FROM fecha_creacion) * 1000)::float8 AS recibido
         FROM puntos_gps
         WHERE chofer_id = $1 AND timestamp_evento >= ${desde} AND timestamp_evento < ${hasta}
         ORDER BY timestamp_evento`,
        [choferId, dia],
      ),
      this.db.pool.query(
        `SELECT n.id AS notario_id, COALESCE(n.nombres || ' ' || n.apellidos, d.nombre) AS nombre,
                COALESCE(n.ci, d.carnet) AS ci, d.imei_ultimos, n.viaje_iniciado_en, rc.nombre AS recinto
         FROM (SELECT $1::uuid AS chofer_id) x
         LEFT JOIN notarios n ON n.chofer_id = x.chofer_id
         LEFT JOIN dispositivos d ON d.chofer_id = x.chofer_id
         LEFT JOIN recintos rc ON rc.id = n.recinto_id`,
        [choferId],
      ),
    ]);
    const persona = quien.rows[0];
    if (!persona?.nombre && !puntosR.rowCount) throw new NotFoundException('Celular sin registro ni puntos');

    const { puntos, segmentos } = segmentar(puntosR.rows as PuntoCrono[]);
    // Cortes de conexión: el celular siguió guardando puntos y los envió al volver la señal.
    const sinConexion = tramosSinConexion(puntosR.rows as PuntoConexion[]);

    // Nombre de cada parada: el recinto o CDL a menos de 200 m; si no, el
    // municipio del recinto más cercano (a menos de 5 km).
    const paradas = segmentos.filter((s) => s.tipo === 'parada') as Array<{ lat: number; lon: number }>;
    const lugares = paradas.length
      ? (
          await this.db.pool.query(
            `SELECT x.k, c.nombre, c.tipo, c.municipio, c.distancia
             FROM unnest($1::float8[], $2::float8[]) WITH ORDINALITY AS x(lat, lon, k)
             LEFT JOIN LATERAL (
               -- latitud/longitud (no "posicion"): son las que usan las geocercas.
               SELECT r.nombre, r.tipo, r.municipio,
                      ST_Distance(ST_SetSRID(ST_MakePoint(r.longitud, r.latitud), 4326)::geography,
                                  ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326)::geography) AS distancia
               FROM recintos r WHERE r.latitud IS NOT NULL AND r.activo
               ORDER BY ST_SetSRID(ST_MakePoint(r.longitud, r.latitud), 4326) <-> ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326)
               LIMIT 1
             ) c ON TRUE
             ORDER BY x.k`,
            [paradas.map((p) => p.lat), paradas.map((p) => p.lon)],
          )
        ).rows
      : [];
    let k = 0;
    const conNombre = segmentos.map((s) => {
      if (s.tipo !== 'parada') {
        const { desde: _d, hasta: _h, ...resto } = s;
        return resto;
      }
      const l = lugares[k++];
      const exacto = l && l.distancia != null && l.distancia <= 200;
      return {
        ...s,
        lugar: exacto ? l.nombre : null,
        lugarTipo: exacto ? l.tipo : null,
        cerca: !exacto && l && l.distancia <= 5000 ? l.municipio : null,
      };
    });

    // Eventos del día: maletas del notario (o escaneadas desde este celular),
    // verificación de su recinto e inicio del recorrido.
    const dDesde = `($1::date::timestamp AT TIME ZONE '${ZONA}')`;
    const dHasta = `(($1::date + 1)::timestamp AT TIME ZONE '${ZONA}')`;
    const eventos = await this.db.pool.query(
      `SELECT * FROM (
         SELECT 'maleta' AS clase, e.tipo, e.estado_nuevo AS detalle, m.codigo_qr AS referencia,
                e.latitud AS lat, e.longitud AS lon, e.creado_en
         FROM maleta_eventos e JOIN maletas m ON m.id = e.maleta_id
         WHERE (m.notario_id = $2::uuid OR e.actor = $3::text)
           AND e.creado_en >= ${dDesde} AND e.creado_en < ${dHasta}
         UNION ALL
         SELECT 'verificacion', CASE WHEN v.cumple THEN 'recinto_cumple' ELSE 'recinto_no_cumple' END,
                v.observaciones, rc.nombre, v.latitud, v.longitud, v.creado_en
         FROM recinto_verificaciones v JOIN recintos rc ON rc.id = v.recinto_id
         WHERE v.notario_id = $2::uuid AND v.creado_en >= ${dDesde} AND v.creado_en < ${dHasta}
       ) x ORDER BY creado_en`,
      [dia, persona?.notario_id ?? null, persona?.imei_ultimos ? `dispositivo-${persona.imei_ultimos}` : null],
    );
    const listaEventos = eventos.rows.map((e) => ({ ...e, ts: new Date(e.creado_en).getTime() }));
    const inicio = persona?.viaje_iniciado_en ? new Date(persona.viaje_iniciado_en).getTime() : null;
    if (inicio && dia === this.diaDe(inicio)) {
      listaEventos.push({ clase: 'viaje', tipo: 'inicio_recorrido', detalle: null, referencia: persona.recinto, lat: null, lon: null, creado_en: persona.viaje_iniciado_en, ts: inicio });
      listaEventos.sort((a, b) => a.ts - b.ts);
    }

    return {
      fecha: dia,
      choferId,
      persona: persona ? { nombre: persona.nombre, ci: persona.ci, recinto: persona.recinto } : null,
      resumen: {
        ...resumir(segmentos),
        puntos: puntos.length,
        inicio: puntos[0]?.ts ?? null,
        fin: puntos[puntos.length - 1]?.ts ?? null,
        cortes: sinConexion.length,
        sinConexionMin: Math.round(sinConexion.reduce((t, c) => t + c.duracionMs, 0) / 60_000),
      },
      segmentos: conNombre,
      eventos: listaEventos.map((e) => ({ ...e, segmento: this.segmentoDe(e.ts, segmentos) })),
      sinConexion: sinConexion.map((c) => ({ ...c, segmento: this.segmentoDe(c.inicio, segmentos) })),
      // Recorrido para el mapa y la reproducción: [lat, lon, ts] simplificado.
      // El cliente corta los trayectos por tiempo (inicio/fin de cada segmento).
      recorrido: simplificar(puntos, 8).map((p) => [p.lat, p.lon, p.ts]),
    };
  }

  private segmentoDe(ts: number, segmentos: Array<{ inicio: number; fin: number }>): number | null {
    if (!segmentos.length) return null;
    let mejor = 0;
    let dist = Infinity;
    segmentos.forEach((s, i) => {
      const d = ts < s.inicio ? s.inicio - ts : ts > s.fin ? ts - s.fin : 0;
      if (d < dist) {
        dist = d;
        mejor = i;
      }
    });
    return mejor;
  }

  private diaDe(ms: number) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  }

  private fecha(fecha?: string): string {
    if (!fecha) return hoyBolivia();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) {
      throw new BadRequestException('fecha debe tener el formato AAAA-MM-DD');
    }
    return fecha;
  }
}
