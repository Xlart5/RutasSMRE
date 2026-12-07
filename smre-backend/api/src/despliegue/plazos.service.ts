import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { GpsGateway } from '../gps/gps.gateway';
import { ActualizarPlazosDto } from './dto/plazos.dto';
import { ESQUEMA_PLAZOS } from './esquema-plazos';

export type Plazos = {
  limiteLlegada: string | null;
  limiteRetorno: string | null;
  toleranciaSalidaMin: number;
  margenRiesgoMin: number;
  actualizadoPor: string | null;
  actualizadoEn: string | null;
};

type AlertaPlazo = {
  /** Identifica la alerta abierta (ruta o recinto) para no duplicarla. */
  clave: string;
  severidad: 'alta' | 'media';
  mensaje: string;
  rutaId: string | null;
  metadata: Record<string, unknown>;
};

/** Tipos de alerta que maneja este servicio. */
export const TIPOS_PLAZO = ['salida_atrasada', 'llegada_en_riesgo', 'material_sin_llegar', 'retorno_atrasado'] as const;

const ZONA = 'America/La_Paz';
const hora = (d: Date | string | number) =>
  new Date(d).toLocaleTimeString('es-BO', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false });
const maletas = (n: number) => `${n} maleta${n === 1 ? '' : 's'}`;

/**
 * Alertas por plazos de la jornada (cada minuto):
 *  - salida_atrasada: pasó la salida programada de una ruta (más la
 *    tolerancia) y todavía hay maletas suyas sin subir al vehículo;
 *  - llegada_en_riesgo: antes del límite de llegada, la llegada estimada de las
 *    maletas a su recinto (inicio del viaje + tiempo planificado de la parada)
 *    deja menos margen que el configurado;
 *  - material_sin_llegar: pasó el límite de llegada y el recinto aún no recibió
 *    todas sus maletas;
 *  - retorno_atrasado: pasó el límite de retorno y hay maletas que no volvieron
 *    al CDL.
 * Cada alerta se actualiza mientras aplica y se cierra sola cuando deja de aplicar.
 */
@Injectable()
export class PlazosService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PlazosService.name);
  private timer: NodeJS.Timeout | null = null;
  private revisando = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: GpsGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(ESQUEMA_PLAZOS);
      this.log.log('Esquema de plazos verificado');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar el esquema de plazos: ${e?.message}`);
    }
    this.timer = setInterval(() => {
      this.revisar().catch((e) => this.log.error(`Error revisando plazos: ${e}`));
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------ configuración

  async obtener(): Promise<Plazos & { alertasAbiertas: Record<string, number> }> {
    const [p, a] = await Promise.all([
      this.db.pool.query('SELECT * FROM plazos_jornada WHERE id = 1'),
      this.db.pool.query(
        `SELECT tipo, count(*)::int AS n FROM alertas
         WHERE estado = 'abierta' AND tipo = ANY($1::text[]) GROUP BY tipo`,
        [TIPOS_PLAZO],
      ),
    ]);
    const f = p.rows[0] ?? {};
    return {
      limiteLlegada: f.limite_llegada ? new Date(f.limite_llegada).toISOString() : null,
      limiteRetorno: f.limite_retorno ? new Date(f.limite_retorno).toISOString() : null,
      toleranciaSalidaMin: Number(f.tolerancia_salida_min ?? 15),
      margenRiesgoMin: Number(f.margen_riesgo_min ?? 30),
      actualizadoPor: f.actualizado_por ?? null,
      actualizadoEn: f.actualizado_en ? new Date(f.actualizado_en).toISOString() : null,
      alertasAbiertas: Object.fromEntries(TIPOS_PLAZO.map((t) => [t, a.rows.find((r) => r.tipo === t)?.n ?? 0])),
    };
  }

  async actualizar(dto: ActualizarPlazosDto, actor: string) {
    const actual = await this.obtener();
    const llegada = dto.limiteLlegada === undefined ? actual.limiteLlegada : dto.limiteLlegada;
    const retorno = dto.limiteRetorno === undefined ? actual.limiteRetorno : dto.limiteRetorno;
    if (llegada && retorno && Date.parse(retorno) <= Date.parse(llegada)) {
      throw new BadRequestException('El límite de retorno debe ser posterior al límite de llegada.');
    }
    await this.db.pool.query(
      `UPDATE plazos_jornada SET
         limite_llegada = $1, limite_retorno = $2,
         tolerancia_salida_min = $3, margen_riesgo_min = $4,
         actualizado_por = $5, actualizado_en = now()
       WHERE id = 1`,
      [llegada, retorno, dto.toleranciaSalidaMin ?? actual.toleranciaSalidaMin,
        dto.margenRiesgoMin ?? actual.margenRiesgoMin, actor],
    );
    this.log.log(`Plazos de la jornada actualizados por ${actor}`);
    await this.revisar();
    return this.obtener();
  }

  // ------------------------------------------------------------------ reglas

  async revisar(): Promise<void> {
    if (this.revisando) return;
    this.revisando = true;
    try {
      const p = await this.obtener();
      await this.sincronizar('salida_atrasada', await this.salidasAtrasadas(p));
      const { riesgo, sinLlegar } = await this.llegadas(p);
      await this.sincronizar('llegada_en_riesgo', riesgo);
      await this.sincronizar('material_sin_llegar', sinLlegar);
      await this.sincronizar('retorno_atrasado', await this.retornos(p));
    } finally {
      this.revisando = false;
    }
  }

  private async salidasAtrasadas(p: Plazos): Promise<AlertaPlazo[]> {
    const r = await this.db.pool.query(
      `SELECT r.id, r.codigo, v.placa, r.salida_programada,
              count(*) FILTER (WHERE m.estado IN ('registrada', 'en_custodia'))::int AS pendientes,
              count(*)::int AS total
       FROM rutas r
       JOIN maletas m ON m.ruta_id = r.id
       LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
       WHERE r.estado IN ('planificada', 'en_curso')
         AND r.salida_programada IS NOT NULL
         AND now() > r.salida_programada + $1 * interval '1 minute'
       GROUP BY r.id, v.placa
       HAVING count(*) FILTER (WHERE m.estado IN ('registrada', 'en_custodia')) > 0`,
      [p.toleranciaSalidaMin],
    );
    return r.rows.map((x) => {
      const atraso = Math.round((Date.now() - new Date(x.salida_programada).getTime()) / 60_000);
      return {
        clave: `ruta:${x.id}`,
        severidad: atraso >= 60 ? 'alta' : 'media',
        mensaje: `El vehículo ${x.placa ?? x.codigo} debía salir a las ${hora(x.salida_programada)} (hace ${atraso} min) y ${maletas(x.pendientes)} de ${x.total} todavía no subieron.`,
        rutaId: x.id,
        metadata: { placa: x.placa, salidaProgramada: x.salida_programada, pendientes: x.pendientes, total: x.total, atrasoMin: atraso },
      };
    });
  }

  /** Maletas que aún no llegan a su recinto, con la llegada estimada por recinto. */
  private async llegadas(p: Plazos): Promise<{ riesgo: AlertaPlazo[]; sinLlegar: AlertaPlazo[] }> {
    if (!p.limiteLlegada) return { riesgo: [], sinLlegar: [] };
    const limite = Date.parse(p.limiteLlegada);
    const r = await this.db.pool.query(
      `WITH pend AS (
         SELECT COALESCE(m.recinto_id, me.recinto_id, n.recinto_id) AS recinto_id, m.ruta_id,
                count(*)::int AS maletas,
                count(*) FILTER (WHERE m.estado = 'en_camino')::int AS en_camino
         FROM maletas m
         LEFT JOIN mesas me ON me.id = m.mesa_id
         LEFT JOIN notarios n ON n.id = m.notario_id
         WHERE m.estado IN ('registrada', 'en_custodia', 'en_camino')
         GROUP BY 1, 2
       )
       SELECT p.recinto_id, rc.codigo, rc.nombre, rc.municipio, p.ruta_id, v.placa, p.maletas, p.en_camino,
              CASE WHEN rp.eta_minutos IS NULL THEN NULL
                   -- Si el viaje no empezó, no puede salir antes de ahora.
                   ELSE GREATEST(COALESCE(ini.inicio, r.salida_programada, now()),
                                 CASE WHEN ini.inicio IS NULL THEN now() ELSE '-infinity'::timestamptz END)
                        + rp.eta_minutos * interval '1 minute'
              END AS llegada_estimada
       FROM pend p
       JOIN recintos rc ON rc.id = p.recinto_id
       LEFT JOIN rutas r ON r.id = p.ruta_id
       LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
       LEFT JOIN ruta_paradas rp ON rp.ruta_id = p.ruta_id AND rp.recinto_id = p.recinto_id
       LEFT JOIN LATERAL (
         SELECT min(viaje_iniciado_en) AS inicio FROM notarios WHERE ruta_id = p.ruta_id
       ) ini ON true`,
    );

    // Un recinto puede recibir maletas de más de un vehículo: se agrupa por recinto.
    const porRecinto = new Map<number, { codigo: string; nombre: string; municipio: string | null; maletas: number; enCamino: number; placas: Set<string>; estimada: number | null; rutaId: string | null }>();
    for (const x of r.rows) {
      const g = porRecinto.get(x.recinto_id) ?? { codigo: x.codigo, nombre: x.nombre, municipio: x.municipio, maletas: 0, enCamino: 0, placas: new Set<string>(), estimada: null, rutaId: x.ruta_id };
      g.maletas += x.maletas;
      g.enCamino += x.en_camino;
      if (x.placa) g.placas.add(x.placa);
      if (x.llegada_estimada) g.estimada = Math.max(g.estimada ?? 0, new Date(x.llegada_estimada).getTime());
      porRecinto.set(x.recinto_id, g);
    }

    const riesgo: AlertaPlazo[] = [];
    const sinLlegar: AlertaPlazo[] = [];
    const ahora = Date.now();
    for (const [recintoId, g] of porRecinto) {
      const placas = [...g.placas].join(', ') || 'sin vehículo asignado';
      const metadata = { recintoId, recintoCodigo: g.codigo, municipio: g.municipio, maletas: g.maletas, enCamino: g.enCamino, placas: [...g.placas], limite: p.limiteLlegada };
      if (ahora >= limite) {
        sinLlegar.push({
          clave: `recinto:${recintoId}`,
          severidad: 'alta',
          mensaje: `Pasó el límite de llegada (${hora(limite)}) y al recinto ${g.nombre} le faltan ${maletas(g.maletas)} (${g.enCamino} en camino). Vehículo: ${placas}.`,
          rutaId: g.rutaId,
          metadata,
        });
      } else if (g.estimada !== null && g.estimada > limite - p.margenRiesgoMin * 60_000) {
        const tarde = g.estimada > limite;
        riesgo.push({
          clave: `recinto:${recintoId}`,
          severidad: tarde ? 'alta' : 'media',
          mensaje: tarde
            ? `Las ${maletas(g.maletas)} del recinto ${g.nombre} llegarían cerca de las ${hora(g.estimada)}, después del límite (${hora(limite)}). Vehículo: ${placas}.`
            : `Las ${maletas(g.maletas)} del recinto ${g.nombre} llegarían cerca de las ${hora(g.estimada)}, con menos de ${p.margenRiesgoMin} min de margen antes del límite (${hora(limite)}). Vehículo: ${placas}.`,
          rutaId: g.rutaId,
          metadata: { ...metadata, llegadaEstimada: new Date(g.estimada).toISOString() },
        });
      }
    }
    return { riesgo, sinLlegar };
  }

  private async retornos(p: Plazos): Promise<AlertaPlazo[]> {
    if (!p.limiteRetorno || Date.now() < Date.parse(p.limiteRetorno)) return [];
    const r = await this.db.pool.query(
      `SELECT COALESCE(m.recinto_id, me.recinto_id, n.recinto_id) AS recinto_id, rc.codigo, rc.nombre, rc.municipio,
              min(m.ruta_id::text)::uuid AS ruta_id,
              count(*) FILTER (WHERE m.estado = 'en_recinto')::int AS en_recinto,
              count(*) FILTER (WHERE m.estado = 'en_retorno')::int AS en_retorno
       FROM maletas m
       LEFT JOIN mesas me ON me.id = m.mesa_id
       LEFT JOIN notarios n ON n.id = m.notario_id
       JOIN recintos rc ON rc.id = COALESCE(m.recinto_id, me.recinto_id, n.recinto_id)
       WHERE m.estado IN ('en_recinto', 'en_retorno')
       GROUP BY 1, 2, 3, 4`,
    );
    return r.rows.map((x) => ({
      clave: `recinto:${x.recinto_id}`,
      severidad: 'alta',
      mensaje: `Pasó el límite de retorno (${hora(p.limiteRetorno!)}) y ${maletas(x.en_recinto + x.en_retorno)} del recinto ${x.nombre} no volvieron al CDL: ${x.en_recinto} siguen en el recinto y ${x.en_retorno} están en camino.`,
      rutaId: x.ruta_id,
      metadata: { recintoId: x.recinto_id, recintoCodigo: x.codigo, municipio: x.municipio, enRecinto: x.en_recinto, enRetorno: x.en_retorno, limite: p.limiteRetorno },
    }));
  }

  /**
   * Deja abiertas exactamente las alertas de `vigentes` para ese tipo: actualiza
   * el mensaje de las que ya estaban, abre (y difunde) las nuevas y cierra las
   * que dejaron de aplicar.
   */
  private async sincronizar(tipo: string, vigentes: AlertaPlazo[]): Promise<void> {
    for (const a of vigentes) {
      const metadata = JSON.stringify({ ...a.metadata, clave: a.clave });
      const upd = await this.db.pool.query(
        `UPDATE alertas SET mensaje = $3, severidad = $4, metadata = $5::jsonb
         WHERE tipo = $1 AND estado = 'abierta' AND metadata->>'clave' = $2`,
        [tipo, a.clave, a.mensaje, a.severidad, metadata],
      );
      if ((upd.rowCount ?? 0) > 0) continue;
      const ins = await this.db.pool.query(
        `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
         VALUES ($1, $2, NULL, $3::uuid, $4, $5::jsonb)
         RETURNING *`,
        [tipo, a.severidad, a.rutaId, a.mensaje, metadata],
      );
      if (ins.rows[0]) this.gateway.broadcastAlerta(ins.rows[0]);
    }
    await this.db.pool.query(
      `UPDATE alertas SET estado = 'cerrada', resuelta_en = now()
       WHERE tipo = $1 AND estado = 'abierta'
         AND NOT (COALESCE(metadata->>'clave', '') = ANY($2::text[]))`,
      [tipo, vigentes.map((a) => a.clave)],
    );
  }
}
