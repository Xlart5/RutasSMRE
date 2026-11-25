import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PuntoGpsDto } from '../gps/dto/punto-gps.dto';
import { CrearAlertaDto } from './dto/crear-alerta.dto';

/** Umbrales de las reglas automáticas */
const UMBRAL_VELOCIDAD_KMH = 80;
const UMBRAL_BATERIA_PCT = 15;
const UMBRAL_PRECISION_M = 60;

@Injectable()
export class AlertasService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Regla: parada prolongada.
   * Si en los últimos 5 minutos el chofer tiene >= 5 puntos, todos con
   * velocidad < 2 km/h y el lapso cubre >= 4 minutos, se genera una alerta
   * (si no existe ya una abierta del mismo tipo para ese chofer).
   */
  async evaluarParada(p: PuntoGpsDto): Promise<any | null> {
    const sql = `
      SELECT COUNT(*)::int AS total,
             MIN(timestamp_evento) AS desde,
             MAX(timestamp_evento) AS hasta,
             MAX(velocidad_kmh) AS vel_max
      FROM puntos_gps
      WHERE chofer_id = $1
        AND timestamp_evento >= now() - interval '5 minutes'
    `;
    const r = await this.db.pool.query(sql, [p.choferId]);
    const row = r.rows[0];
    const total = Number(row.total ?? 0);
    const velMax = Number(row.vel_max ?? 0);
    const desde = row.desde ? new Date(row.desde) : null;
    const hasta = row.hasta ? new Date(row.hasta) : null;

    const lapsoMs = desde && hasta ? hasta.getTime() - desde.getTime() : 0;

    if (total >= 5 && velMax < 2 && lapsoMs >= 4 * 60 * 1000) {
      const existe = await this.db.pool.query(
        `SELECT 1 FROM alertas
         WHERE chofer_id = $1 AND tipo = 'parada_prolongada' AND estado = 'abierta'
         LIMIT 1`,
        [p.choferId],
      );
      if ((existe.rowCount ?? 0) === 0) {
        const ins = await this.db.pool.query(
          `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
           VALUES ('parada_prolongada', 'media', $1, $2, $3, $4)
           RETURNING *`,
          [
            p.choferId,
            p.rutaId ?? null,
            'El vehículo lleva más de 5 minutos detenido',
            JSON.stringify({ total, velMax, desde, hasta }),
          ],
        );
        return ins.rows[0];
      }
    }
    return null;
  }

  /**
   * Regla: pérdida de señal.
   * Choferes con actividad en los últimos 30 min pero sin puntos en los
   * últimos 5 min, sin alerta de sin_conexion abierta.
   */
  async detectarSinConexion(): Promise<any[]> {
    const sql = `
      WITH ultimos AS (
        SELECT chofer_id, MAX(timestamp_evento) AS ultimo
        FROM puntos_gps
        WHERE timestamp_evento >= now() - interval '30 minutes'
        GROUP BY chofer_id
      )
      SELECT u.chofer_id, u.ultimo
      FROM ultimos u
      WHERE u.ultimo < now() - interval '5 minutes'
        AND NOT EXISTS (
          SELECT 1 FROM alertas a
          WHERE a.chofer_id = u.chofer_id
            AND a.tipo = 'sin_conexion'
            AND a.estado = 'abierta'
        )
    `;
    const r = await this.db.pool.query(sql);
    const creadas: any[] = [];
    for (const row of r.rows) {
      const ins = await this.db.pool.query(
        `INSERT INTO alertas (tipo, severidad, chofer_id, mensaje, metadata)
         VALUES ('sin_conexion', 'alta', $1, $2, $3)
         RETURNING *`,
        [
          row.chofer_id,
          'Sin señal GPS por más de 5 minutos',
          JSON.stringify({ ultimo: row.ultimo }),
        ],
      );
      creadas.push(ins.rows[0]);
    }
    return creadas;
  }

  /**
   * Crea una alerta si no existe ya una abierta del mismo tipo para el chofer.
   */
  private async crearAlerta(
    tipo: string,
    severidad: string,
    p: PuntoGpsDto,
    mensaje: string,
    metadata: Record<string, unknown>,
  ): Promise<any | null> {
    const existe = await this.db.pool.query(
      `SELECT 1 FROM alertas
       WHERE chofer_id = $1 AND tipo = $2 AND estado = 'abierta'
       LIMIT 1`,
      [p.choferId, tipo],
    );
    if ((existe.rowCount ?? 0) > 0) return null;

    const ins = await this.db.pool.query(
      `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        tipo,
        severidad,
        p.choferId,
        p.rutaId ?? null,
        mensaje,
        JSON.stringify(metadata),
      ],
    );
    return ins.rows[0];
  }

  /** Regla: exceso de velocidad. */
  async evaluarVelocidad(p: PuntoGpsDto): Promise<any | null> {
    const vel = Number(p.velocidadKmh ?? 0);
    if (vel <= UMBRAL_VELOCIDAD_KMH) return null;
    return this.crearAlerta(
      'exceso_velocidad',
      'alta',
      p,
      `Exceso de velocidad: ${vel.toFixed(0)} km/h (límite ${UMBRAL_VELOCIDAD_KMH} km/h)`,
      {
        velocidadKmh: vel,
        umbral: UMBRAL_VELOCIDAD_KMH,
        timestamp: p.timestampEvento,
      },
    );
  }

  /** Regla: batería baja del dispositivo. */
  async evaluarBateria(p: PuntoGpsDto): Promise<any | null> {
    if (p.bateriaPct === null || p.bateriaPct === undefined) return null;
    if (p.bateriaPct > UMBRAL_BATERIA_PCT) return null;
    return this.crearAlerta(
      'bateria_baja',
      'media',
      p,
      `Batería baja en el dispositivo: ${p.bateriaPct}%`,
      { bateriaPct: p.bateriaPct, umbral: UMBRAL_BATERIA_PCT },
    );
  }

  /** Regla: GPS impreciso persistente (3 de los últimos 5 puntos). */
  async evaluarPrecision(p: PuntoGpsDto): Promise<any | null> {
    if (p.precisionMetros === null || p.precisionMetros === undefined) {
      return null;
    }
    const r = await this.db.pool.query(
      `SELECT COUNT(*)::int AS malos
       FROM (
         SELECT precision_metros
         FROM puntos_gps
         WHERE chofer_id = $1
         ORDER BY timestamp_evento DESC
         LIMIT 5
       ) t
       WHERE precision_metros > $2`,
      [p.choferId, UMBRAL_PRECISION_M],
    );
    const malos = Number(r.rows[0]?.malos ?? 0);
    if (malos < 3) return null;
    return this.crearAlerta(
      'gps_impreciso',
      'baja',
      p,
      `Precisión GPS degradada (>${UMBRAL_PRECISION_M} m en ${malos} de los últimos 5 puntos)`,
      {
        malos,
        umbral: UMBRAL_PRECISION_M,
        ultimaPrecision: p.precisionMetros,
      },
    );
  }

  /**
   * Alerta manual (SOS / observación) desde la app del chofer.
   * Se guarda como alerta abierta para que el panel del TED la vea al instante.
   */
  async registrarManual(dto: CrearAlertaDto): Promise<any> {
    const r = await this.db.pool.query(
      `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        dto.tipo.trim().toLowerCase(),
        dto.severidad ?? 'media',
        dto.choferId,
        dto.rutaId ?? null,
        dto.mensaje.trim(),
        JSON.stringify({
          origen: 'app-chofer',
          latitud: dto.latitud ?? null,
          longitud: dto.longitud ?? null,
          reportadaEn: new Date().toISOString(),
        }),
      ],
    );
    return r.rows[0];
  }

  async listar(estado?: string): Promise<any[]> {
    const params: any[] = [];
    let where = '';
    if (estado) {
      where = 'WHERE estado = $1';
      params.push(estado);
    }
    const r = await this.db.pool.query(
      `SELECT * FROM alertas ${where} ORDER BY creada_en DESC LIMIT 200`,
      params,
    );
    return r.rows;
  }

  async cerrar(id: number): Promise<any | null> {
    const r = await this.db.pool.query(
      `UPDATE alertas
       SET estado = 'cerrada', resuelta_en = now()
       WHERE id = $1
       RETURNING *`,
      [id],
    );
    return r.rows[0] ?? null;
  }
}
