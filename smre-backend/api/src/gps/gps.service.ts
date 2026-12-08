import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { celdaCsv } from '../common/csv';
import { AlertasService } from '../alertas/alertas.service';
import { GpsGateway } from './gps.gateway';
import { PuntoGpsDto } from './dto/punto-gps.dto';
import { DESFASE_ALERTA_MS, DESFASE_TOLERADO_MS, validarHora } from '../common/hora';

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

  /** Un punto suelto: se procesa como un lote de uno. */
  async insertar(p: PuntoGpsDto, desfaseMs = 0) {
    const r = await this.insertarLote([p], desfaseMs);
    return r.resultados[0];
  }

  /**
   * Lote de puntos (lo normal: la app envía cada ~10 s). Escala a ~1 400
   * celulares porque:
   *  - inserta todo el lote en una sola sentencia (unnest);
   *  - actualiza posiciones_actuales con el último punto de cada celular;
   *  - evalúa las alertas solo con ese último punto;
   *  - difunde a los paneles como máximo una posición cada 2 s por celular.
   *
   * La hora de cada punto se corrige con el desfase del reloj del celular
   * (`desfaseMs`, ver common/hora.ts). Un punto con hora imposible (futura o
   * de hace más de 7 días) se descarta: se responde como no aceptado para que
   * la app no lo reenvíe y no congele la posición del notario en el mapa.
   */
  async insertarLote(entrada: PuntoGpsDto[], desfaseMs = 0) {
    if (!entrada.length) return { recibidos: 0, resultados: [] };
    const ahora = Date.now();
    const descartados = new Map<string, string>();
    const puntos: PuntoGpsDto[] = [];
    for (const p of entrada) {
      const v = validarHora(p.timestampEvento, desfaseMs, ahora);
      if (v.ok && v.hora) puntos.push({ ...p, timestampEvento: v.hora.toISOString() });
      else descartados.set(p.eventId, v.motivo ?? 'hora_invalida');
    }
    if (descartados.size) {
      this.logger.warn(`Se descartaron ${descartados.size} puntos GPS con hora imposible (desfase ${Math.round(desfaseMs / 1000)} s)`);
    }
    void this.revisarReloj(entrada[0].choferId, desfaseMs);
    const desfaseS = desfaseMs ? Math.round(desfaseMs / 1000) : null;
    const res = puntos.length ? await this.guardarPuntos(puntos, desfaseS) : { rows: [] as any[] };
    return this.procesarInsertados(entrada, puntos, res.rows, descartados);
  }

  private guardarPuntos(puntos: PuntoGpsDto[], desfaseS: number | null) {
    const col = <T>(f: (p: PuntoGpsDto) => T) => puntos.map(f);
    return this.db.pool.query(
      `INSERT INTO puntos_gps
         (event_id, chofer_id, ruta_id, dispositivo_id, posicion,
          latitud, longitud, velocidad_kmh, precision_metros,
          bateria_pct, conectado, timestamp_evento, desfase_reloj_s)
       SELECT x.e, x.c, x.r, x.d, ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326)::geography,
              x.lat, x.lon, x.v, x.pr, x.b, x.con, x.ts, $12::int
       FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::text[], $5::float8[], $6::float8[],
                   $7::float8[], $8::float8[], $9::int[], $10::bool[], $11::timestamptz[])
            AS x(e, c, r, d, lat, lon, v, pr, b, con, ts)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING id, event_id, chofer_id, ruta_id, latitud, longitud,
                 velocidad_kmh, timestamp_evento, fecha_creacion`,
      [
        col((p) => p.eventId),
        col((p) => p.choferId),
        col((p) => p.rutaId ?? null),
        col((p) => p.dispositivoId ?? null),
        col((p) => p.latitud),
        col((p) => p.longitud),
        col((p) => p.velocidadKmh ?? 0),
        col((p) => p.precisionMetros ?? null),
        col((p) => (p.bateriaPct == null ? null : Math.round(p.bateriaPct))),
        col((p) => p.conectado ?? true),
        col((p) => p.timestampEvento),
        desfaseS,
      ],
    );
  }

  private async procesarInsertados(
    entrada: PuntoGpsDto[],
    puntos: PuntoGpsDto[],
    filas: any[],
    descartados: Map<string, string>,
  ) {
    const insertados = new Map<string, any>(filas.map((r) => [r.event_id, r] as [string, any]));

    // Último punto nuevo de cada celular.
    const ultimos = new Map<string, PuntoGpsDto>();
    for (const p of puntos) {
      if (!insertados.has(p.eventId)) continue;
      const previo = ultimos.get(p.choferId);
      if (!previo || Date.parse(p.timestampEvento) > Date.parse(previo.timestampEvento)) {
        ultimos.set(p.choferId, p);
      }
    }
    // Posiciones simuladas: alerta alta por celular (deduplicada en AlertasService).
    const simulados = new Map<string, { p: PuntoGpsDto; n: number }>();
    for (const p of puntos) {
      if (!p.simulado || !insertados.has(p.eventId)) continue;
      const s = simulados.get(p.choferId);
      simulados.set(p.choferId, { p: s?.p ?? p, n: (s?.n ?? 0) + 1 });
    }
    for (const { p, n } of simulados.values()) {
      this.logger.warn(`Ubicación simulada de ${p.choferId} (${n} puntos)`);
      void this.alertas.alertarUbicacionSimulada(p, n).catch(() => undefined);
    }

    if (ultimos.size) {
      await this.actualizarPosiciones([...ultimos.values()]);
      for (const p of ultimos.values()) {
        this.difundir(insertados.get(p.eventId));
        void this.evaluarAlertas(p);
      }
    }

    return {
      recibidos: entrada.length,
      descartados: descartados.size,
      resultados: entrada.map((p) => {
        const motivo = descartados.get(p.eventId);
        if (motivo) return { aceptado: false, duplicado: false, id: null, motivo };
        const row = insertados.get(p.eventId);
        return { aceptado: true, duplicado: !row, id: row?.id ?? null };
      }),
    };
  }

  /**
   * Reloj del celular: si está desfasado más de 5 minutos se avisa al centro
   * de monitoreo (alerta reloj_desfasado) para que llamen al notario; la
   * alerta se cierra sola cuando el celular vuelve a enviar con la hora bien.
   */
  private async revisarReloj(choferId: string, desfaseMs: number) {
    try {
      if (Math.abs(desfaseMs) >= DESFASE_ALERTA_MS) {
        const min = Math.round(Math.abs(desfaseMs) / 60_000);
        const sentido = desfaseMs > 0 ? 'atrasado' : 'adelantado';
        const r = await this.db.pool.query(
          `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
           SELECT 'reloj_desfasado', 'media', $1::uuid,
                  (SELECT ruta_id FROM notarios WHERE chofer_id = $1::uuid LIMIT 1),
                  $2, $3::jsonb
           WHERE NOT EXISTS (SELECT 1 FROM alertas WHERE chofer_id = $1::uuid
                             AND tipo = 'reloj_desfasado' AND estado = 'abierta')
           RETURNING *`,
          [choferId,
            `El reloj del celular está ${sentido} ${min} min. Las horas se corrigen en el servidor, pero conviene que el notario active la hora automática.`,
            JSON.stringify({ desfaseSegundos: Math.round(desfaseMs / 1000) })],
        );
        if (r.rows[0]) this.gateway.broadcastAlerta(r.rows[0]);
      } else if (Math.abs(desfaseMs) <= DESFASE_TOLERADO_MS) {
        await this.db.pool.query(
          `UPDATE alertas SET estado = 'cerrada', resuelta_en = now()
           WHERE chofer_id = $1::uuid AND tipo = 'reloj_desfasado' AND estado = 'abierta'`,
          [choferId],
        );
      }
    } catch (e: any) {
      this.logger.warn(`No se pudo revisar el reloj del celular: ${e?.message}`);
    }
  }

  /** Última posición por celular (para el mapa en vivo) y aviso por WebSocket. */
  private async actualizarPosiciones(puntos: PuntoGpsDto[]) {
    try {
      const r = await this.db.pool.query(
        `INSERT INTO posiciones_actuales
           (chofer_id, notario_id, ruta_id, latitud, longitud, velocidad_kmh,
            precision_m, bateria_pct, ts_evento, actualizado_en)
         SELECT x.c, n.id, n.ruta_id, x.lat, x.lon, x.v, x.pr, x.b, x.ts, now()
         FROM unnest($1::uuid[], $2::float8[], $3::float8[], $4::float8[], $5::float8[],
                     $6::int[], $7::timestamptz[]) AS x(c, lat, lon, v, pr, b, ts)
         LEFT JOIN notarios n ON n.chofer_id = x.c
         ON CONFLICT (chofer_id) DO UPDATE SET
           notario_id = EXCLUDED.notario_id, ruta_id = EXCLUDED.ruta_id,
           latitud = EXCLUDED.latitud, longitud = EXCLUDED.longitud,
           velocidad_kmh = EXCLUDED.velocidad_kmh, precision_m = EXCLUDED.precision_m,
           bateria_pct = EXCLUDED.bateria_pct, ts_evento = EXCLUDED.ts_evento,
           actualizado_en = now()
         -- La posición vieja también se reemplaza si quedó "en el futuro" por un
         -- reloj adelantado: si no, el notario quedaría congelado en el mapa.
         WHERE posiciones_actuales.ts_evento < EXCLUDED.ts_evento
            OR posiciones_actuales.ts_evento > now() + interval '2 minutes'
         RETURNING chofer_id, notario_id, ruta_id, latitud, longitud, velocidad_kmh,
                   bateria_pct, ts_evento,
                   (SELECT circunscripcion FROM notarios WHERE id = notario_id) AS circunscripcion`,
        [
          puntos.map((p) => p.choferId),
          puntos.map((p) => p.latitud),
          puntos.map((p) => p.longitud),
          puntos.map((p) => p.velocidadKmh ?? 0),
          puntos.map((p) => p.precisionMetros ?? null),
          puntos.map((p) => (p.bateriaPct == null ? null : Math.round(p.bateriaPct))),
          puntos.map((p) => p.timestampEvento),
        ],
      );
      for (const fila of r.rows) this.gateway.emitirPosicion(fila);
    } catch (e: any) {
      this.logger.warn(`No se pudo actualizar posiciones_actuales: ${e?.message}`);
    }
  }

  /** Difusión del punto "crudo" (mapa histórico de líneas): máx. 1 cada 2 s por celular. */
  private readonly ultimaDifusion = new Map<string, number>();

  private difundir(row: any) {
    if (!row) return;
    const ahora = Date.now();
    if (ahora - (this.ultimaDifusion.get(row.chofer_id) ?? 0) < 2_000) return;
    this.ultimaDifusion.set(row.chofer_id, ahora);
    this.gateway.broadcast(row);
  }

  /** Última evaluación de reglas por celular: basta una cada 30 s. */
  private readonly ultimaEvaluacion = new Map<string, number>();

  private async evaluarAlertas(p: PuntoGpsDto) {
    const ahora = Date.now();
    if (ahora - (this.ultimaEvaluacion.get(p.choferId) ?? 0) < 30_000) return;
    this.ultimaEvaluacion.set(p.choferId, ahora);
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
    const esc = (v: unknown) => celdaCsv(v, ',');
    const lines = [cols.join(',')];
    for (const row of rows) {
      lines.push(cols.map((c) => esc(row[c])).join(','));
    }
    return lines.join('\n');
  }
}
