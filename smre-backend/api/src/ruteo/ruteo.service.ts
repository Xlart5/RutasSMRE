import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { RutasService } from '../rutas/rutas.service';
import { capacidadMaletas } from '../ugle/capacidad';
import {
  CambiarVehiculoDto,
  ConfirmarRuteoDto,
  GenerarRuteoDto,
  MoverNotarioDto,
} from './dto/ruteo.dto';
import { ESQUEMA_RUTEO } from './esquema-ruteo';
import {
  cabe,
  largoRecorrido,
  OpcionesRuteo,
  ordenarParadas,
  Paquete,
  planificarRutas,
  Punto,
  Recinto,
  ResultadoRuteo,
  RutaPlan,
  Vehiculo,
} from './ruteador';

type Plan = ResultadoRuteo;

type Datos = {
  origen: Punto & { id: number; nombre: string };
  recintos: Map<number, Recinto & { codigo: string; nombre: string; municipio: string | null }>;
  paquetes: Map<string, Paquete>;
  flota: Map<number, Vehiculo & { placa: string; descripcion: string; tipo: string; chofer: string | null; telefono: string | null }>;
  opciones: Required<Pick<OpcionesRuteo, 'maletasPorAsientoLibre' | 'pesoPersonaKg' | 'pesoMaletaKg' | 'factorVial' | 'velocidadKmh' | 'radioDemandaKm' | 'desvioMaxKm'>>;
};

/**
 * Generación de rutas del transporte electoral: arma los recorridos de la
 * flota de la UGLE llevando a cada notario con todas sus maletas.
 */
@Injectable()
export class RuteoService implements OnModuleInit {
  private readonly log = new Logger(RuteoService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly rutas: RutasService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(ESQUEMA_RUTEO);
      this.log.log('Esquema de ruteo verificado');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar el esquema de ruteo: ${e?.message}`);
    }
  }

  // ----------------------------------------------------------- preparación

  async preparacion() {
    const [cdls, r, lotes] = await Promise.all([
      this.db.pool.query(`SELECT id, codigo, nombre FROM recintos WHERE tipo = 'cdl' AND activo ORDER BY nombre`),
      this.db.pool.query(`
        SELECT
          (SELECT count(*)::int FROM notarios WHERE estado <> 'baja' AND recinto_id IS NOT NULL) AS notarios_con_recinto,
          (SELECT count(*)::int FROM notarios WHERE estado <> 'baja' AND recinto_id IS NULL) AS notarios_sin_recinto,
          (SELECT count(*)::int FROM mesas WHERE notario_id IS NOT NULL) AS maletas,
          (SELECT count(*)::int FROM vehiculos WHERE estado = 'disponible') AS vehiculos_disponibles,
          (SELECT count(*)::int FROM vehiculos WHERE estado = 'asignado') AS vehiculos_asignados`),
      this.db.pool.query(`
        SELECT (SELECT id FROM ruteo_lotes WHERE estado = 'borrador' ORDER BY id DESC LIMIT 1) AS lote_borrador,
               (SELECT id FROM ruteo_lotes WHERE estado = 'confirmado' ORDER BY id DESC LIMIT 1) AS lote_confirmado`),
    ]);
    // Capacidad de la flota en "unidades": maletas + notarios × maletas por asiento libre.
    const cfg = await this.config();
    const flota = await this.db.pool.query(`SELECT * FROM vehiculos WHERE estado = 'disponible'`);
    let asientos = 0;
    let unidades = 0;
    for (const v of flota.rows) {
      const cap = capacidadMaletas(v, cfg.carga).maletas;
      asientos += Number(v.asientos);
      unidades += cap + Number(v.asientos) * cfg.opciones.maletasPorAsientoLibre;
    }
    const k = cfg.opciones.maletasPorAsientoLibre;
    const demanda = r.rows[0].maletas + r.rows[0].notarios_con_recinto * k;
    return {
      cdls: cdls.rows,
      ...r.rows[0],
      ...lotes.rows[0],
      flota: { asientos, unidades },
      demanda: { unidades: demanda },
      suficiente: asientos >= r.rows[0].notarios_con_recinto && unidades >= demanda,
    };
  }

  // ----------------------------------------------------------- generar

  async generar(dto: GenerarRuteoDto, actor: string) {
    const datos = await this.datos(dto.cdlId, dto);
    if (!datos.paquetes.size) {
      throw new BadRequestException('No hay notarios con recinto asignado: confirme primero la asignación de maletas.');
    }
    if (!datos.flota.size) {
      throw new BadRequestException('No hay vehículos disponibles: registre la flota en UGLE.');
    }
    const t0 = Date.now();
    const plan = planificarRutas(
      datos.origen,
      [...datos.recintos.values()],
      [...datos.paquetes.values()],
      [...datos.flota.values()],
      datos.opciones,
    );
    const ms = Date.now() - t0;
    return this.enTransaccion(async (c) => {
      await c.query(`UPDATE ruteo_lotes SET estado = 'descartado' WHERE estado = 'borrador'`);
      const r = await c.query(
        `INSERT INTO ruteo_lotes (cdl_id, parametros, plan, metricas, advertencias, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          dto.cdlId,
          JSON.stringify({ ...dto, ...datos.opciones }),
          JSON.stringify(plan),
          JSON.stringify({ ...this.metricas(plan, datos), milisegundos: ms }),
          JSON.stringify(plan.advertencias),
          actor,
        ],
      );
      this.log.log(`Planificación ${r.rows[0].id}: ${plan.rutas.length} rutas en ${ms} ms`);
      return { loteId: Number(r.rows[0].id), metricas: this.metricas(plan, datos), advertencias: plan.advertencias };
    });
  }

  async lotes() {
    const r = await this.db.pool.query(
      `SELECT l.id, l.estado, l.metricas, l.creado_por, l.creado_en, l.confirmado_en, c.nombre AS cdl
       FROM ruteo_lotes l JOIN recintos c ON c.id = l.cdl_id ORDER BY l.id DESC LIMIT 30`,
    );
    return r.rows;
  }

  /** Planificación con nombres, cargas y ocupación de cada vehículo. */
  async lote(id: number) {
    const lote = await this.obtenerLote(id);
    const plan: Plan = lote.plan;
    const datos = await this.datos(Number(lote.cdl_id), lote.parametros, plan);
    const notarios = await this.db.pool.query(
      `SELECT n.id, n.ci, n.nombres || ' ' || n.apellidos AS nombre, n.telefono,
              COALESCE(array_agg(m.numero ORDER BY m.numero) FILTER (WHERE m.id IS NOT NULL), '{}') AS mesas
       FROM notarios n LEFT JOIN mesas m ON m.notario_id = n.id
       WHERE n.id = ANY($1::uuid[]) GROUP BY n.id`,
      [[...plan.rutas.flatMap((r) => r.paradas.flatMap((p) => p.notarios)), ...plan.sinRuta.map((s) => s.notarioId)]],
    );
    const nPorId = new Map<string, any>(notarios.rows.map((n) => [n.id, n] as [string, any]));
    const k = datos.opciones.maletasPorAsientoLibre;
    const rutas = plan.rutas.map((r) => {
      const v = datos.flota.get(r.vehiculoId);
      const espacio = v ? v.capacidadMaletas + (v.asientos - r.notarios) * k : 0;
      return {
        ...r,
        vehiculo: v
          ? { id: v.id, placa: v.placa, descripcion: v.descripcion, tipo: v.tipo, chofer: v.chofer, telefono: v.telefono, asientos: v.asientos, capacidadMaletas: v.capacidadMaletas }
          : { id: r.vehiculoId, placa: '¿?', descripcion: 'Vehículo ya no disponible' },
        usoAsientos: v ? Math.round((r.notarios / v.asientos) * 100) : null,
        usoCarga: espacio > 0 ? Math.round((r.maletas / espacio) * 100) : null,
        paradas: r.paradas.map((p) => {
          const rec = datos.recintos.get(p.recintoId);
          return {
            ...p,
            recinto: rec ? { codigo: rec.codigo, nombre: rec.nombre, municipio: rec.municipio, lat: rec.lat, lon: rec.lon } : null,
            notarios: p.notarios.map((nid) => ({ id: nid, ...(nPorId.get(nid) ?? {}), maletas: datos.paquetes.get(nid)?.maletas ?? 0 })),
          };
        }),
      };
    });
    const libres = plan.vehiculosSinUso
      .map((vid) => datos.flota.get(vid))
      .filter(Boolean)
      .map((v) => ({ id: v!.id, placa: v!.placa, descripcion: v!.descripcion, tipo: v!.tipo, asientos: v!.asientos, capacidadMaletas: v!.capacidadMaletas }));
    return {
      id: Number(lote.id),
      estado: lote.estado,
      creado_en: lote.creado_en,
      confirmado_en: lote.confirmado_en,
      cdl: datos.origen,
      parametros: lote.parametros,
      advertencias: lote.advertencias,
      metricas: this.metricas(plan, datos),
      rutas,
      sinRuta: plan.sinRuta.map((s) => ({ ...s, ...(nPorId.get(s.notarioId) ?? {}), maletas: datos.paquetes.get(s.notarioId)?.maletas ?? 0 })),
      vehiculosSinUso: libres,
    };
  }

  /**
   * Trazado por calles (OSRM) de cada ruta de la propuesta, para el mapa.
   * Va aparte del lote para que la lista no espere al servidor de rutas.
   * Las rutas sin trazado (OSRM caído o no configurado) no aparecen: el mapa
   * las dibuja en línea recta.
   */
  async geometrias(id: number): Promise<Record<string, [number, number][]>> {
    const lote = await this.obtenerLote(id);
    const plan: Plan = lote.plan;
    const datos = await this.datos(Number(lote.cdl_id), lote.parametros, plan);
    const salida: Record<string, [number, number][]> = {};
    for (let i = 0; i < plan.rutas.length; i += 6) {
      await Promise.all(
        plan.rutas.slice(i, i + 6).map(async (r) => {
          const paradas = r.paradas.map((p) => datos.recintos.get(p.recintoId)).filter(Boolean) as Punto[];
          if (paradas.length !== r.paradas.length) return;
          const g = await this.rutas.rutaOsrm([datos.origen, ...paradas, datos.origen]);
          if (g?.puntos?.length) {
            salida[String(r.vehiculoId)] = g.puntos.map((p) => [Number(p.lat.toFixed(5)), Number(p.lon.toFixed(5))]);
          }
        }),
      );
    }
    return salida;
  }

  // ----------------------------------------------------------- ajustes

  /** Pasa un notario (con todas sus maletas) a otro vehículo, o lo deja sin ruta. */
  async mover(id: number, dto: MoverNotarioDto) {
    const lote = await this.exigirBorrador(id);
    const plan: Plan = lote.plan;
    const datos = await this.datos(Number(lote.cdl_id), lote.parametros, plan);
    const paquete = datos.paquetes.get(dto.notarioId);
    if (!paquete) throw new NotFoundException('El notario no está en esta planificación');

    const origenRuta = plan.rutas.find((r) => r.paradas.some((p) => p.notarios.includes(dto.notarioId)));
    if (origenRuta && origenRuta.vehiculoId === dto.vehiculoId) {
      throw new BadRequestException('El notario ya va en ese vehículo');
    }

    let destino: RutaPlan | undefined;
    if (dto.vehiculoId != null) {
      const v = datos.flota.get(dto.vehiculoId);
      if (!v) throw new BadRequestException('El vehículo no está disponible');
      destino = plan.rutas.find((r) => r.vehiculoId === dto.vehiculoId);
      const n = (destino?.notarios ?? 0) + 1;
      const m = (destino?.maletas ?? 0) + paquete.maletas;
      if (!cabe(v, n, m, datos.opciones)) {
        throw new ConflictException(
          `No entra en ${v.placa}: quedaría con ${n} notarios y ${m} maletas ` +
            `(asientos ${v.asientos}, carga ${v.capacidadMaletas} maletas + asientos libres).`,
        );
      }
      if (!destino) {
        if (!plan.vehiculosSinUso.includes(dto.vehiculoId)) {
          throw new BadRequestException('El vehículo no está libre en esta planificación');
        }
        destino = { vehiculoId: dto.vehiculoId, paradas: [], notarios: 0, maletas: 0, distanciaKm: 0, duracionMin: 0 };
        plan.rutas.push(destino);
        plan.vehiculosSinUso = plan.vehiculosSinUso.filter((x) => x !== dto.vehiculoId);
      }
    }

    // Quitar del origen.
    if (origenRuta) {
      for (const p of origenRuta.paradas) p.notarios = p.notarios.filter((x) => x !== dto.notarioId);
      origenRuta.paradas = origenRuta.paradas.filter((p) => p.notarios.length);
      this.recalcular(origenRuta, datos);
      if (!origenRuta.paradas.length) {
        plan.rutas = plan.rutas.filter((r) => r !== origenRuta);
        plan.vehiculosSinUso.push(origenRuta.vehiculoId);
      }
    } else {
      plan.sinRuta = plan.sinRuta.filter((s) => s.notarioId !== dto.notarioId);
    }

    // Poner en el destino.
    if (destino) {
      const parada = destino.paradas.find((p) => p.recintoId === paquete.recintoId);
      if (parada) parada.notarios.push(dto.notarioId);
      else destino.paradas.push({ recintoId: paquete.recintoId, notarios: [dto.notarioId], maletas: 0 });
      this.recalcular(destino, datos);
    } else {
      plan.sinRuta.push({ notarioId: dto.notarioId, motivo: 'Quitado a mano' });
    }
    await this.guardarPlan(id, plan);
    return { ok: true };
  }

  /** Cambia el vehículo de una ruta por otro libre (por ejemplo, uno más chico). */
  async cambiarVehiculo(id: number, dto: CambiarVehiculoDto) {
    const lote = await this.exigirBorrador(id);
    const plan: Plan = lote.plan;
    const datos = await this.datos(Number(lote.cdl_id), lote.parametros, plan);
    const ruta = plan.rutas.find((r) => r.vehiculoId === dto.vehiculoActual);
    if (!ruta) throw new NotFoundException('Ese vehículo no tiene ruta en esta planificación');
    if (!plan.vehiculosSinUso.includes(dto.vehiculoNuevo)) throw new BadRequestException('El vehículo nuevo no está libre');
    const v = datos.flota.get(dto.vehiculoNuevo);
    if (!v) throw new BadRequestException('El vehículo nuevo no está disponible');
    if (!cabe(v, ruta.notarios, ruta.maletas, datos.opciones)) {
      throw new ConflictException(`La carga (${ruta.notarios} notarios, ${ruta.maletas} maletas) no entra en ${v.placa}`);
    }
    ruta.vehiculoId = dto.vehiculoNuevo;
    plan.vehiculosSinUso = [...plan.vehiculosSinUso.filter((x) => x !== dto.vehiculoNuevo), dto.vehiculoActual];
    await this.guardarPlan(id, plan);
    return { ok: true };
  }

  // ----------------------------------------------------------- confirmar

  async confirmar(id: number, dto: ConfirmarRuteoDto, actor: string) {
    const lote = await this.exigirBorrador(id);
    const otro = await this.db.pool.query(`SELECT id FROM ruteo_lotes WHERE estado = 'confirmado' LIMIT 1`);
    if (otro.rowCount) {
      throw new ConflictException(`La planificación ${otro.rows[0].id} sigue confirmada: reviértala antes de confirmar otra.`);
    }
    const plan: Plan = lote.plan;
    const datos = await this.datos(Number(lote.cdl_id), lote.parametros, plan);
    for (const r of plan.rutas) {
      if (!datos.flota.has(r.vehiculoId)) {
        throw new ConflictException(`El vehículo ${r.vehiculoId} ya no está disponible: genere de nuevo.`);
      }
    }

    // Geometría por calles (OSRM) fuera de la transacción, de a 6 rutas.
    const geometrias = new Map<number, { puntos: Punto[]; distanciaKm: number; duracionMin: number } | null>();
    for (let i = 0; i < plan.rutas.length; i += 6) {
      await Promise.all(
        plan.rutas.slice(i, i + 6).map(async (r) => {
          const puntos = [datos.origen, ...r.paradas.map((p) => datos.recintos.get(p.recintoId)!), datos.origen];
          geometrias.set(r.vehiculoId, await this.rutas.rutaOsrm(puntos));
        }),
      );
    }

    const salida = dto.salida ? new Date(dto.salida) : null;
    return this.enTransaccion(async (c) => {
      let creadas = 0;
      for (const r of plan.rutas) {
        const v = datos.flota.get(r.vehiculoId)!;
        const osrm = geometrias.get(r.vehiculoId);
        const puntos: Punto[] = osrm?.puntos?.length
          ? osrm.puntos
          : [datos.origen, ...r.paradas.map((p) => datos.recintos.get(p.recintoId)!), datos.origen];
        const distancia = osrm?.distanciaKm ?? r.distanciaKm;
        const duracion = osrm?.duracionMin ?? r.duracionMin;
        const ins = await c.query(
          `INSERT INTO rutas (codigo, nombre, estado, origen_lat, origen_lon, origen, geometria,
             distancia_km, duracion_min, optimizada, creada_por, vehiculo_id, cdl_id, lote_ruteo_id, salida_programada)
           VALUES ($1, $2, 'planificada', $3, $4, ST_SetSRID(ST_MakePoint($4, $3), 4326)::geography,
             ST_SetSRID(ST_GeomFromGeoJSON($5), 4326)::geography, $6, $7, TRUE, $8, $9, $10, $11, $12)
           RETURNING id`,
          [
            `R${id}-${v.placa}`,
            `${v.placa} · ${v.descripcion} · ${r.paradas.length} parada${r.paradas.length === 1 ? '' : 's'}`,
            datos.origen.lat,
            datos.origen.lon,
            JSON.stringify({ type: 'LineString', coordinates: puntos.map((p) => [p.lon, p.lat]) }),
            distancia,
            duracion,
            actor,
            v.id,
            datos.origen.id,
            id,
            salida,
          ],
        );
        const rutaId = ins.rows[0].id;
        // Tramos y llegada estimada de cada parada.
        let prev: Punto = datos.origen;
        let acumuladoKm = 0;
        for (const [i, p] of r.paradas.entries()) {
          const rec = datos.recintos.get(p.recintoId)!;
          const tramo = largoRecorrido(prev, [rec], datos.opciones.factorVial) / 2;
          acumuladoKm += tramo;
          prev = rec;
          await c.query(
            `INSERT INTO ruta_paradas (ruta_id, recinto_id, orden, estado, distancia_desde_anterior_km, eta_minutos, notarios, maletas)
             VALUES ($1, $2, $3, 'pendiente', $4, $5, $6, $7)`,
            [rutaId, p.recintoId, i + 1, Math.round(tramo * 10) / 10,
              Math.round((acumuladoKm / datos.opciones.velocidadKmh) * 60), p.notarios.length, p.maletas],
          );
        }
        const notarios = r.paradas.flatMap((p) => p.notarios);
        await c.query('UPDATE notarios SET ruta_id = $1, actualizado_en = now() WHERE id = ANY($2::uuid[])', [rutaId, notarios]);
        await c.query('UPDATE maletas SET ruta_id = $1, actualizada_en = now() WHERE notario_id = ANY($2::uuid[])', [rutaId, notarios]);
        await c.query(`UPDATE vehiculos SET estado = 'asignado', ruta_id = $1, actualizado_en = now() WHERE id = $2`, [rutaId, v.id]);
        creadas++;
      }
      await c.query(
        `UPDATE ruteo_lotes SET estado = 'confirmado', confirmado_por = $2, confirmado_en = now() WHERE id = $1`,
        [id, actor],
      );
      this.log.log(`Planificación ${id} confirmada por ${actor}: ${creadas} rutas`);
      return { rutasCreadas: creadas, conGeometriaPorCalles: [...geometrias.values()].filter(Boolean).length };
    });
  }

  async descartar(id: number) {
    await this.exigirBorrador(id);
    await this.db.pool.query(`UPDATE ruteo_lotes SET estado = 'descartado' WHERE id = $1`, [id]);
    return { ok: true };
  }

  /** Deshace una planificación confirmada si ninguna de sus rutas empezó. */
  async revertir(id: number) {
    const lote = await this.obtenerLote(id);
    if (lote.estado !== 'confirmado') throw new ConflictException('Solo se revierte una planificación confirmada');
    const empezadas = await this.db.pool.query(
      `SELECT count(*)::int AS n FROM rutas WHERE lote_ruteo_id = $1 AND estado <> 'planificada'`,
      [id],
    );
    if (empezadas.rows[0].n) {
      throw new ConflictException(`${empezadas.rows[0].n} rutas ya empezaron: no se puede revertir la planificación.`);
    }
    return this.enTransaccion(async (c) => {
      const ids = (await c.query('SELECT id FROM rutas WHERE lote_ruteo_id = $1', [id])).rows.map((r) => r.id);
      await c.query('UPDATE maletas SET ruta_id = NULL WHERE ruta_id = ANY($1::uuid[])', [ids]);
      await c.query('UPDATE notarios SET ruta_id = NULL WHERE ruta_id = ANY($1::uuid[])', [ids]);
      await c.query(
        `UPDATE vehiculos SET estado = 'disponible', ruta_id = NULL, actualizado_en = now() WHERE ruta_id = ANY($1::uuid[])`,
        [ids],
      );
      await c.query('DELETE FROM rutas WHERE id = ANY($1::uuid[])', [ids]);
      await c.query(`UPDATE ruteo_lotes SET estado = 'revertido', revertido_en = now() WHERE id = $1`, [id]);
      return { rutasEliminadas: ids.length };
    });
  }

  /** CSV (Excel): una fila por notario, en el orden de cada recorrido. */
  async exportarCsv(id: number): Promise<string> {
    const l = await this.lote(id);
    const celda = (v: unknown) => {
      const t = v == null ? '' : String(v);
      return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const filas = [
      'Placa;Vehículo;Chofer;Teléfono chofer;Parada;Recinto;Municipio;CI notario;Notario;Teléfono notario;Maletas;Mesas;Km ruta;Minutos ruta',
    ];
    for (const r of l.rutas) {
      for (const [i, p] of r.paradas.entries()) {
        for (const n of p.notarios as any[]) {
          filas.push([
            r.vehiculo.placa, r.vehiculo.descripcion, (r.vehiculo as any).chofer, (r.vehiculo as any).telefono, i + 1,
            p.recinto?.nombre, p.recinto?.municipio, n.ci, n.nombre, n.telefono, n.maletas,
            (n.mesas ?? []).join(' '), r.distanciaKm, r.duracionMin,
          ].map(celda).join(';'));
        }
      }
    }
    for (const s of l.sinRuta as any[]) {
      filas.push(['SIN RUTA', s.motivo, '', '', '', '', '', s.ci, s.nombre, s.telefono, s.maletas, (s.mesas ?? []).join(' '), '', ''].map(celda).join(';'));
    }
    return '\uFEFF' + filas.join('\r\n');
  }

  // ----------------------------------------------------------- apoyo

  private recalcular(ruta: RutaPlan, datos: Datos) {
    const conCoord = ruta.paradas.map((p) => ({ ...p, ...datos.recintos.get(p.recintoId)! }));
    const orden = ordenarParadas(datos.origen, conCoord, (p) => p.notarios.length);
    ruta.paradas = orden.map((p) => ({
      recintoId: p.recintoId,
      notarios: p.notarios,
      maletas: p.notarios.reduce((t, nid) => t + (datos.paquetes.get(nid)?.maletas ?? 0), 0),
    }));
    ruta.notarios = ruta.paradas.reduce((t, p) => t + p.notarios.length, 0);
    ruta.maletas = ruta.paradas.reduce((t, p) => t + p.maletas, 0);
    const km = largoRecorrido(datos.origen, orden, datos.opciones.factorVial);
    ruta.distanciaKm = Math.round(km * 10) / 10;
    ruta.duracionMin = Math.round((km / datos.opciones.velocidadKmh) * 60);
  }

  private metricas(plan: Plan, datos: Datos) {
    const k = datos.opciones.maletasPorAsientoLibre;
    let asientos = 0;
    let usoCarga = 0;
    for (const r of plan.rutas) {
      const v = datos.flota.get(r.vehiculoId);
      if (!v) continue;
      asientos += v.asientos;
      const espacio = v.capacidadMaletas + (v.asientos - r.notarios) * k;
      usoCarga += espacio > 0 ? r.maletas / espacio : 0;
    }
    const notarios = plan.rutas.reduce((t, r) => t + r.notarios, 0);
    const masLarga = plan.rutas.reduce((m, r) => (r.distanciaKm > m.distanciaKm ? r : m), { distanciaKm: 0, duracionMin: 0 } as RutaPlan);
    return {
      rutas: plan.rutas.length,
      vehiculosLibres: plan.vehiculosSinUso.length,
      notariosConRuta: notarios,
      notariosSinRuta: plan.sinRuta.length,
      maletas: plan.rutas.reduce((t, r) => t + r.maletas, 0),
      kmTotales: Math.round(plan.rutas.reduce((t, r) => t + r.distanciaKm, 0)),
      rutaMasLargaKm: masLarga.distanciaKm,
      rutaMasLargaMin: masLarga.duracionMin,
      ocupacionAsientos: asientos ? Math.round((notarios / asientos) * 100) : 0,
      ocupacionCarga: plan.rutas.length ? Math.round((usoCarga / plan.rutas.length) * 100) : 0,
    };
  }

  /**
   * Carga los datos del ruteo. Si se pasa un plan, también incluye los
   * vehículos y notarios de ese plan aunque ya no estén disponibles.
   */
  private async datos(cdlId: number, parametros: Partial<GenerarRuteoDto> = {}, plan?: Plan): Promise<Datos> {
    const cfg = await this.config(parametros);
    const cdl = await this.db.pool.query(
      `SELECT id, nombre, latitud AS lat, longitud AS lon FROM recintos WHERE id = $1 AND tipo = 'cdl'`,
      [cdlId],
    );
    if (!cdl.rows[0] || cdl.rows[0].lat == null) throw new BadRequestException('El CDL no existe o no tiene coordenadas');

    const enPlan = plan ? plan.rutas.map((r) => r.vehiculoId).concat(plan.vehiculosSinUso) : [];
    const [paquetes, flota] = await Promise.all([
      this.db.pool.query(
        `SELECT n.id, n.recinto_id, count(m.id)::int AS maletas,
                r.codigo, r.nombre, r.municipio, r.latitud AS lat, r.longitud AS lon
         FROM notarios n
         JOIN recintos r ON r.id = n.recinto_id
         LEFT JOIN mesas m ON m.notario_id = n.id
         WHERE n.estado <> 'baja' AND r.estado_verificacion <> 'depurado' AND r.latitud IS NOT NULL
         GROUP BY n.id, r.id`,
      ),
      this.db.pool.query(
        `SELECT * FROM vehiculos
         WHERE (estado = 'disponible' AND (cdl_id IS NULL OR cdl_id = $1)) OR id = ANY($2::bigint[])`,
        [cdlId, enPlan],
      ),
    ]);
    const recintos: Datos['recintos'] = new Map();
    const pq: Datos['paquetes'] = new Map();
    for (const p of paquetes.rows) {
      const rid = Number(p.recinto_id);
      recintos.set(rid, { id: rid, lat: p.lat, lon: p.lon, codigo: p.codigo, nombre: p.nombre, municipio: p.municipio });
      pq.set(p.id, { notarioId: p.id, recintoId: rid, maletas: p.maletas });
    }
    const fl: Datos['flota'] = new Map();
    for (const v of flota.rows) {
      fl.set(Number(v.id), {
        id: Number(v.id),
        asientos: Number(v.asientos),
        capacidadMaletas: capacidadMaletas(v, cfg.carga).maletas,
        cargaMaxKg: v.carga_max_kg == null ? null : Number(v.carga_max_kg),
        placa: v.placa,
        descripcion: `${v.marca} ${v.modelo}`,
        tipo: v.tipo,
        chofer: v.chofer_nombre,
        telefono: v.chofer_telefono,
      });
    }
    return { origen: { ...cdl.rows[0], id: Number(cdl.rows[0].id) }, recintos, paquetes: pq, flota: fl, opciones: cfg.opciones };
  }

  private async config(parametros: Partial<GenerarRuteoDto> = {}) {
    const r = await this.db.pool.query('SELECT clave, valor FROM config_logistica');
    const v = Object.fromEntries(r.rows.map((x) => [x.clave, Number(x.valor)]));
    return {
      carga: {
        maleta: [v.maleta_largo_cm ?? 60, v.maleta_ancho_cm ?? 45, v.maleta_alto_cm ?? 35] as [number, number, number],
        pesoMaletaKg: v.maleta_peso_kg ?? 10,
        aprovechamiento: v.aprovechamiento_carga ?? 0.85,
        pesoPersonaKg: v.peso_persona_kg ?? 75,
      },
      opciones: {
        maletasPorAsientoLibre: parametros.maletasPorAsientoLibre ?? v.maletas_por_asiento_libre ?? 1,
        pesoPersonaKg: v.peso_persona_kg ?? 75,
        pesoMaletaKg: v.maleta_peso_kg ?? 10,
        factorVial: v.factor_vial ?? 1.35,
        velocidadKmh: v.velocidad_promedio_kmh ?? 40,
        radioDemandaKm: v.radio_demanda_km ?? 15,
        desvioMaxKm: parametros.desvioMaxKm ?? v.desvio_max_km ?? 40,
      },
    };
  }

  private async guardarPlan(id: number, plan: Plan) {
    await this.db.pool.query('UPDATE ruteo_lotes SET plan = $2 WHERE id = $1', [id, JSON.stringify(plan)]);
  }

  private async obtenerLote(id: number) {
    const r = await this.db.pool.query('SELECT * FROM ruteo_lotes WHERE id = $1', [id]);
    if (!r.rows[0]) throw new NotFoundException(`La planificación ${id} no existe`);
    return r.rows[0];
  }

  private async exigirBorrador(id: number) {
    const lote = await this.obtenerLote(id);
    if (lote.estado !== 'borrador') {
      throw new ConflictException(`La planificación está ${lote.estado}: ya no se puede modificar`);
    }
    return lote;
  }

  private async enTransaccion<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.db.pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
}
