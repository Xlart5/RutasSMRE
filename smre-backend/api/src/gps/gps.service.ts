import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AlertasService } from '../alertas/alertas.service';
import { GpsGateway } from './gps.gateway';
import { PuntoGpsDto } from './dto/punto-gps.dto';

export interface FiltroHistorial {
  rutaId?: string;
  choferId?: string;
  desde?: string;
  hasta?: string;
  limit?: number;
}

@Injectable()
export class GpsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GpsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: GpsGateway,
    private readonly alertas: AlertasService,
  ) {}

  onModuleInit(): void {
    // Chequeo periódico de pérdida de señal (cada 60 s)
    this.timer = setInterval(() => {
      this.alertas
        .detectarSinConexion()
        .then((creadas) => {
          for (const a of creadas) {
            this.logger.warn(`Alerta sin_conexion para chofer ${a.chofer_id}`);
            this.gateway.broadcastAlerta(a);
          }
        })
        .catch((e) => this.logger.error(`Error detectando sin_conexion: ${e}`));
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async insertar(p: PuntoGpsDto) {
    const sql = `
      INSERT INTO puntos_gps
        (event_id, chofer_id, ruta_id, dispositivo_id, posicion,
         latitud, longitud, velocidad_kmh, precision_metros,
         bateria_pct, conectado, timestamp_evento)
      VALUES
        ($1, $2, $3, $4,
         ST_SetSRID(ST_MakePoint($5, $6), 4326)::geography,
         $6, $5, $7, $8, $9, $10, $11)
      ON CONFLICT (event_id) DO NOTHING
      RETURNING id, event_id, chofer_id, ruta_id, latitud, longitud,
                velocidad_kmh, timestamp_evento, fecha_creacion
    `;

    const values = [
      p.eventId,
      p.choferId,
      p.rutaId ?? null,
      p.dispositivoId ?? null,
      p.longitud,
      p.latitud,
      p.velocidadKmh ?? 0,
      p.precisionMetros ?? null,
      p.bateriaPct ?? null,
      p.conectado ?? true,
      p.timestampEvento,
    ];

    const res = await this.db.pool.query(sql, values);
    const row = res.rows[0];

    if (row) {
      this.gateway.broadcast(row);

      // Motor de alertas: evalúa todas las reglas sobre el punto recibido
      try {
        const creadas = await Promise.all([
          this.alertas.evaluarParada(p),
          this.alertas.evaluarVelocidad(p),
          this.alertas.evaluarBateria(p),
          this.alertas.evaluarPrecision(p),
        ]);
        for (const alerta of creadas) {
          if (alerta) {
            this.logger.warn(`Alerta ${alerta.tipo} para chofer ${p.choferId}`);
            this.gateway.broadcastAlerta(alerta);
          }
        }
      } catch (e) {
        this.logger.error(`Error evaluando alertas: ${e}`);
      }
    }

    return {
      aceptado: true,
      duplicado: !row,
      id: row?.id ?? null,
    };
  }

  async insertarLote(puntos: PuntoGpsDto[]) {
    const resultados = [];
    for (const p of puntos) {
      resultados.push(await this.insertar(p));
    }
    return { recibidos: puntos.length, resultados };
  }

  // ==========================================================
  // HISTORIAL Y AUDITORÍA
  // ==========================================================

  /** Rutas con actividad registrada, para el selector del historial. */
  async listarRutas(desde?: string, hasta?: string) {
    const params: any[] = [];
    const cond: string[] = ['ruta_id IS NOT NULL'];
    if (desde) {
      params.push(desde);
      cond.push(`timestamp_evento >= $${params.length}`);
    }
    if (hasta) {
      params.push(hasta);
      cond.push(`timestamp_evento <= $${params.length}`);
    }
    const r = await this.db.pool.query(
      `SELECT ruta_id,
              COUNT(*)::int AS puntos,
              COUNT(DISTINCT chofer_id)::int AS choferes,
              MIN(timestamp_evento) AS inicio,
              MAX(timestamp_evento) AS fin
       FROM puntos_gps
       WHERE ${cond.join(' AND ')}
       GROUP BY ruta_id
       ORDER BY MAX(timestamp_evento) DESC
       LIMIT 100`,
      params,
    );
    return r.rows;
  }

  /** Choferes con actividad registrada, para auditoría por conductor. */
  async listarChoferes(desde?: string, hasta?: string) {
    const params: any[] = [];
    const cond: string[] = ['TRUE'];
    if (desde) {
      params.push(desde);
      cond.push(`timestamp_evento >= $${params.length}`);
    }
    if (hasta) {
      params.push(hasta);
      cond.push(`timestamp_evento <= $${params.length}`);
    }
    const r = await this.db.pool.query(
      `SELECT chofer_id,
              COUNT(*)::int AS puntos,
              COUNT(DISTINCT ruta_id)::int AS rutas,
              MIN(timestamp_evento) AS inicio,
              MAX(timestamp_evento) AS fin
       FROM puntos_gps
       WHERE ${cond.join(' AND ')}
       GROUP BY chofer_id
       ORDER BY MAX(timestamp_evento) DESC
       LIMIT 100`,
      params,
    );
    return r.rows;
  }

  /**
   * Puntos de un recorrido ordenados cronológicamente (ascendente).
   * Toma los N más recientes y luego los ordena para dibujar la línea.
   */
  async historial(f: FiltroHistorial) {
    const params: any[] = [];
    const cond: string[] = [];
    if (f.rutaId) {
      params.push(f.rutaId);
      cond.push(`ruta_id = $${params.length}`);
    }
    if (f.choferId) {
      params.push(f.choferId);
      cond.push(`chofer_id = $${params.length}`);
    }
    if (f.desde) {
      params.push(f.desde);
      cond.push(`timestamp_evento >= $${params.length}`);
    }
    if (f.hasta) {
      params.push(f.hasta);
      cond.push(`timestamp_evento <= $${params.length}`);
    }
    const limit = Math.min(Math.max(Number(f.limit) || 5000, 1), 50000);
    const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
    const r = await this.db.pool.query(
      `SELECT * FROM (
         SELECT id, event_id, chofer_id, ruta_id, latitud, longitud,
                velocidad_kmh, precision_metros, bateria_pct, conectado,
                timestamp_evento
         FROM puntos_gps
         ${where}
         ORDER BY timestamp_evento DESC
         LIMIT ${limit}
       ) t
       ORDER BY timestamp_evento ASC`,
      params,
    );
    return r.rows;
  }

  /**
   * Regresión lineal (MCO) por chofer sobre las vistas analíticas de PostGIS:
   * proyecta el ETA a una distancia meta, el minuto crítico de batería (15 %)
   * y la tendencia de velocidad. Los coeficientes se calculan en PostgreSQL con
   * regr_slope / regr_intercept / regr_r2.
   */
  async calcularRegresion(choferId: string, distanciaMetaKm = 30.0) {
    const meta = Math.min(Math.max(Number(distanciaMetaKm) || 30, 1), 500);
    const r = await this.db.pool.query(
      `SELECT * FROM v_regresion_lineal_smre
       WHERE chofer_id = $1
       ORDER BY ultima_lectura DESC
       LIMIT 1`,
      [choferId],
    );
    const row = r.rows[0];
    const beta1 = row ? Number(row.eta_beta1_km_min) : NaN;

    if (!row || !Number.isFinite(beta1) || beta1 <= 0) {
      return {
        choferId,
        disponible: false,
        mensaje: 'Muestras insuficientes para ajustar la regresión lineal',
      };
    }

    const beta0 = Number(row.eta_beta0_km);
    const distanciaActual = Number(row.distancia_actual_km ?? 0);
    const distanciaRestanteKm = Math.max(0, meta - distanciaActual);
    const etaMinutosRestantes = distanciaRestanteKm / beta1;
    const tiempoTotalEstMin = (meta - beta0) / beta1;

    return {
      choferId,
      rutaId: row.ruta_id,
      disponible: true,
      muestras: Number(row.muestras),
      ultimaLectura: row.ultima_lectura,
      distanciaMetaKm: meta,
      modeloEta: {
        beta0: Number(beta0.toFixed(4)),
        beta1KmPorMin: Number(beta1.toFixed(4)),
        velocidadMediaProyectadaKmh: Number((beta1 * 60).toFixed(2)),
        r2: Number(Number(row.eta_r2 ?? 0).toFixed(4)),
        distanciaActualKm: Number(distanciaActual.toFixed(3)),
        distanciaRestanteKm: Number(distanciaRestanteKm.toFixed(3)),
        etaMinutosRestantes: Number(etaMinutosRestantes.toFixed(1)),
        tiempoTotalEstimadoMin: Number(tiempoTotalEstMin.toFixed(1)),
      },
      modeloBateria: {
        beta0: row.bat_beta0_pct === null ? null : Number(Number(row.bat_beta0_pct).toFixed(2)),
        beta1PctPorMin:
          row.bat_beta1_pct_min === null
            ? null
            : Number(Number(row.bat_beta1_pct_min).toFixed(4)),
        r2: row.bat_r2 === null ? null : Number(Number(row.bat_r2).toFixed(4)),
        minutoCritico15Pct:
          row.min_estimado_bateria_15pct === null
            ? null
            : Number(Number(row.min_estimado_bateria_15pct).toFixed(1)),
      },
      modeloTendenciaVelocidad: {
        beta0Kmh: row.vel_beta0_kmh === null ? null : Number(Number(row.vel_beta0_kmh).toFixed(2)),
        pendienteKmhPorMin:
          row.vel_beta1_aceleracion === null
            ? null
            : Number(Number(row.vel_beta1_aceleracion).toFixed(3)),
        r2: row.vel_r2 === null ? null : Number(Number(row.vel_r2).toFixed(4)),
      },
    };
  }

  /** Exporta el recorrido filtrado a CSV (auditoría / transparencia). */
  async exportarCsv(f: FiltroHistorial): Promise<string> {    const rows = await this.historial({ ...f, limit: 50000 });
    const cols = [
      'id',
      'event_id',
      'chofer_id',
      'ruta_id',
      'latitud',
      'longitud',
      'velocidad_kmh',
      'precision_metros',
      'bateria_pct',
      'conectado',
      'timestamp_evento',
    ];
    const esc = (v: any) => {
      if (v === null || v === undefined) return '';
      const s = v instanceof Date ? v.toISOString() : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [cols.join(',')];
    for (const row of rows) {
      lines.push(cols.map((c) => esc(row[c])).join(','));
    }
    return lines.join('\n');
  }
}
