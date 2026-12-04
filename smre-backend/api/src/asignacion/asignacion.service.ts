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
import {
  GenerarAsignacionDto,
  ImportarMesasDto,
  IntercambiarDto,
  MoverMesaDto,
} from './dto/asignacion.dto';
import { ESQUEMA_ASIGNACION } from './esquema-asignacion';
import { asignarMesas, metricas } from './optimizador';

type FilaDetalle = {
  notario_id: string;
  ci: string;
  nombre: string;
  telefono: string | null;
  notario_provincia: string | null;
  notario_municipio: string | null;
  domicilio_lat: number | null;
  domicilio_lon: number | null;
  recinto_id: string;
  recinto_codigo: string;
  recinto_nombre: string;
  recinto_provincia: string | null;
  recinto_lat: number;
  recinto_lon: number;
  distancia_km: number;
  mesas: number[];
  mesa_ids: string[];
};

/**
 * Asignación de mesas (cada mesa es una maleta) a notarios por cercanía a su
 * domicilio. Las propuestas se guardan como lotes: borrador → confirmado (o
 * descartado) → revertido.
 */
@Injectable()
export class AsignacionService implements OnModuleInit {
  private readonly log = new Logger(AsignacionService.name);

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(ESQUEMA_ASIGNACION);
      this.log.log('Esquema de asignación verificado');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar el esquema de asignación: ${e?.message}`);
    }
  }

  // ------------------------------------------------------- preparación

  async preparacion() {
    const r = await this.db.pool.query(`
      SELECT
        (SELECT count(*)::int FROM notarios WHERE estado <> 'baja') AS notarios,
        (SELECT count(*)::int FROM notarios WHERE estado <> 'baja' AND domicilio IS NOT NULL) AS notarios_con_domicilio,
        (SELECT count(*)::int FROM recintos WHERE tipo = 'recinto' AND activo AND estado_verificacion <> 'depurado') AS recintos,
        (SELECT count(*)::int FROM recintos WHERE tipo = 'recinto' AND activo AND estado_verificacion <> 'depurado'
           AND num_mesas IS NULL) AS recintos_sin_num_mesas,
        (SELECT COALESCE(sum(num_mesas), 0)::int FROM recintos WHERE tipo = 'recinto' AND activo
           AND estado_verificacion <> 'depurado') AS mesas_declaradas,
        (SELECT count(*)::int FROM mesas m JOIN recintos r ON r.id = m.recinto_id
           WHERE r.estado_verificacion <> 'depurado') AS mesas_generadas,
        (SELECT count(*)::int FROM mesas WHERE maleta_id IS NOT NULL) AS mesas_con_maleta,
        (SELECT count(*)::int FROM mesas WHERE notario_id IS NOT NULL) AS mesas_con_notario,
        (SELECT id FROM asignacion_lotes WHERE estado = 'borrador' ORDER BY id DESC LIMIT 1) AS lote_borrador,
        (SELECT id FROM asignacion_lotes WHERE estado = 'confirmado' ORDER BY id DESC LIMIT 1) AS lote_confirmado`);
    return r.rows[0];
  }

  /** Carga cuántas mesas tiene cada recinto (archivo del OEP: código;mesas). */
  async importarMesas(dto: ImportarMesasDto) {
    const errores: Array<{ fila: number; codigo?: string; mensaje: string }> = [];
    let actualizados = 0;
    const inicio = dto.filaInicial ?? 1;
    for (const [k, f] of dto.filas.entries()) {
      const fila = inicio + k;
      const codigo = String(f.codigo ?? '').trim().toUpperCase();
      const mesas = Number(f.mesas);
      if (!codigo) {
        errores.push({ fila, mensaje: 'Falta el código del recinto' });
        continue;
      }
      if (!Number.isInteger(mesas) || mesas < 0 || mesas > 200) {
        errores.push({ fila, codigo, mensaje: 'Las mesas deben ser un entero entre 0 y 200' });
        continue;
      }
      const r = await this.db.pool.query(
        `UPDATE recintos SET num_mesas = $2, actualizado_en = now()
         WHERE upper(codigo) = $1 AND tipo = 'recinto' RETURNING id`,
        [codigo, mesas],
      );
      if (r.rowCount) actualizados++;
      else errores.push({ fila, codigo, mensaje: 'Recinto no encontrado' });
    }
    return { actualizados, errores };
  }

  /**
   * Crea las mesas que falten (1..num_mesas) en los recintos no depurados y
   * enlaza las maletas ya registradas que aún no tienen mesa.
   */
  async generarMesas() {
    return this.enTransaccion(async (c) => {
      const creadas = await c.query(`
        INSERT INTO mesas (recinto_id, numero)
        SELECT r.id, g.n
        FROM recintos r, generate_series(1, r.num_mesas) AS g(n)
        WHERE r.tipo = 'recinto' AND r.activo AND r.estado_verificacion <> 'depurado'
          AND r.num_mesas > 0
        ON CONFLICT (recinto_id, numero) DO NOTHING`);
      const sobrantes = await c.query(`
        SELECT count(*)::int AS n FROM mesas m JOIN recintos r ON r.id = m.recinto_id
        WHERE m.numero > COALESCE(r.num_mesas, 0)`);
      const enlazadas = await c.query(`
        WITH libres AS (
          SELECT id, recinto_id, row_number() OVER (PARTITION BY recinto_id ORDER BY numero) AS k
          FROM mesas WHERE maleta_id IS NULL
        ), sueltas AS (
          SELECT id, recinto_id, row_number() OVER (PARTITION BY recinto_id ORDER BY codigo_qr) AS k
          FROM maletas WHERE mesa_id IS NULL AND recinto_id IS NOT NULL
        ), pares AS (
          SELECT l.id AS mesa_id, s.id AS maleta_id
          FROM libres l JOIN sueltas s ON s.recinto_id = l.recinto_id AND s.k = l.k
        ), m AS (
          UPDATE mesas SET maleta_id = pares.maleta_id FROM pares WHERE mesas.id = pares.mesa_id
          RETURNING mesas.id, mesas.maleta_id, mesas.notario_id
        )
        UPDATE maletas SET mesa_id = m.id, notario_id = COALESCE(m.notario_id, maletas.notario_id)
        FROM m WHERE maletas.id = m.maleta_id`);
      return {
        mesasCreadas: creadas.rowCount ?? 0,
        mesasSobrantes: sobrantes.rows[0].n,
        maletasEnlazadas: enlazadas.rowCount ?? 0,
      };
    });
  }

  // ------------------------------------------------------- propuestas

  async generar(dto: GenerarAsignacionDto, actor: string) {
    // La cantidad de maletas de cada recinto (num_mesas) es la que manda: se
    // crean los lugares que falten antes de repartirlos entre los notarios.
    await this.generarMesas();
    const estados = dto.soloHabilitados ? `('habilitado')` : `('pendiente', 'habilitado', 'observado')`;
    const [notarios, recintos, sinDomicilio] = await Promise.all([
      this.db.pool.query(
        `SELECT id, domicilio_lat AS lat, domicilio_lon AS lon, provincia
         FROM notarios WHERE estado <> 'baja' AND domicilio IS NOT NULL ORDER BY id`,
      ),
      this.db.pool.query(
        `SELECT r.id, r.latitud AS lat, r.longitud AS lon, r.provincia,
                array_agg(m.id ORDER BY m.numero) AS mesas
         FROM recintos r JOIN mesas m ON m.recinto_id = r.id
         WHERE r.tipo = 'recinto' AND r.activo AND r.posicion IS NOT NULL
           AND r.estado_verificacion IN ${estados}
         GROUP BY r.id`,
      ),
      this.db.pool.query(
        `SELECT count(*)::int AS n FROM notarios WHERE estado <> 'baja' AND domicilio IS NULL`,
      ),
    ]);
    if (!recintos.rowCount) {
      throw new BadRequestException(
        'No hay mesas para asignar: cargue las mesas por recinto y genérelas primero.',
      );
    }
    if (!notarios.rowCount) {
      throw new BadRequestException('No hay notarios con domicilio registrado.');
    }

    const recintosEntrada = recintos.rows.map((r) => ({
      id: Number(r.id),
      lat: r.lat,
      lon: r.lon,
      provincia: r.provincia,
      mesas: (r.mesas as string[]).map(Number),
    }));
    const totalMesas = recintosEntrada.reduce((s, r) => s + r.mesas.length, 0);
    const t0 = Date.now();
    const resultado = asignarMesas(notarios.rows, recintosEntrada, {
      minMesas: dto.minMesas ?? 3,
      maxMesas: dto.maxMesas ?? 6,
    });
    const ms = Date.now() - t0;
    const advertencias = [...resultado.advertencias];
    if (sinDomicilio.rows[0].n) {
      advertencias.unshift(
        `${sinDomicilio.rows[0].n} notarios no tienen domicilio y quedaron fuera de la asignación.`,
      );
    }
    const m = { ...metricas(resultado, totalMesas), segundos: Math.round(ms / 100) / 10 };

    return this.enTransaccion(async (c) => {
      // Solo un borrador a la vez: el anterior se descarta.
      await c.query(`UPDATE asignacion_lotes SET estado = 'descartado' WHERE estado = 'borrador'`);
      const lote = await c.query(
        `INSERT INTO asignacion_lotes (parametros, metricas, advertencias, creado_por)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [JSON.stringify(dto), JSON.stringify(m), JSON.stringify(advertencias), actor],
      );
      const loteId = lote.rows[0].id;
      const mesaIds: number[] = [];
      const notarioIds: string[] = [];
      const recintoIds: number[] = [];
      const distancias: number[] = [];
      for (const a of resultado.asignaciones) {
        for (const mesa of a.mesas) {
          mesaIds.push(mesa);
          notarioIds.push(a.notarioId);
          recintoIds.push(a.recintoId);
          distancias.push(a.distanciaKm);
        }
      }
      await c.query(
        `INSERT INTO asignacion_detalle (lote_id, mesa_id, notario_id, recinto_id, distancia_km)
         SELECT $1, * FROM unnest($2::bigint[], $3::uuid[], $4::bigint[], $5::float8[])`,
        [loteId, mesaIds, notarioIds, recintoIds, distancias],
      );
      this.log.log(
        `Propuesta ${loteId}: ${m.notariosAsignados} notarios, ${m.mesasAsignadas}/${totalMesas} mesas en ${ms} ms`,
      );
      return { loteId: Number(loteId), metricas: m, advertencias };
    });
  }

  async lotes() {
    const r = await this.db.pool.query(
      `SELECT id, estado, metricas, creado_por, creado_en, confirmado_por, confirmado_en, revertido_en
       FROM asignacion_lotes ORDER BY id DESC LIMIT 30`,
    );
    return r.rows;
  }

  async lote(id: number) {
    const lote = await this.obtenerLote(id);
    const filas = await this.filasLote(id);
    const reserva = await this.db.pool.query(
      `SELECT n.id, n.ci, n.nombres || ' ' || n.apellidos AS nombre, n.provincia, n.municipio
       FROM notarios n
       WHERE n.estado <> 'baja' AND n.domicilio IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM asignacion_detalle d WHERE d.lote_id = $1 AND d.notario_id = n.id)
       ORDER BY n.apellidos`,
      [id],
    );
    // Mesas sin notario por recinto (solo las que faltan).
    const faltantes = await this.db.pool.query(
      `SELECT r.id, r.codigo, r.nombre, array_agg(m.numero ORDER BY m.numero) AS mesas
       FROM mesas m JOIN recintos r ON r.id = m.recinto_id
       WHERE r.estado_verificacion <> 'depurado'
         AND NOT EXISTS (SELECT 1 FROM asignacion_detalle d WHERE d.lote_id = $1 AND d.mesa_id = m.id)
       GROUP BY r.id ORDER BY r.codigo`,
      [id],
    );
    return {
      ...lote,
      metricasActuales: this.metricasDeFilas(filas, faltantes.rows, reserva.rowCount ?? 0),
      asignaciones: filas,
      reserva: reserva.rows,
      mesasSinNotario: faltantes.rows,
    };
  }

  /** Líneas domicilio → recinto para dibujar en el mapa. */
  async mapa(id: number) {
    await this.obtenerLote(id);
    const filas = await this.filasLote(id);
    return filas
      .filter((f) => f.domicilio_lat != null)
      .map((f) => ({
        notarioId: f.notario_id,
        nombre: f.nombre,
        recinto: f.recinto_nombre,
        desde: [f.domicilio_lat, f.domicilio_lon],
        hasta: [f.recinto_lat, f.recinto_lon],
        distanciaKm: f.distancia_km,
        mesas: f.mesas.length,
        fueraDeProvincia: !!(f.notario_provincia && f.recinto_provincia && f.notario_provincia !== f.recinto_provincia),
      }));
  }

  // ------------------------------------------------------- ajustes manuales

  /**
   * Intercambia dos notarios: cada uno se lleva el recinto y las mesas del
   * otro. Si B está en reserva, A queda en reserva y B toma su lugar.
   */
  async intercambiar(id: number, dto: IntercambiarDto) {
    if (dto.notarioA === dto.notarioB) throw new BadRequestException('Elija dos notarios distintos');
    await this.exigirBorrador(id);
    return this.enTransaccion(async (c) => {
      const datos = await c.query(
        `SELECT id, domicilio_lat AS lat, domicilio_lon AS lon, estado, domicilio IS NOT NULL AS con_domicilio
         FROM notarios WHERE id = ANY($1::uuid[])`,
        [[dto.notarioA, dto.notarioB]],
      );
      if (datos.rowCount !== 2) throw new NotFoundException('Notario no encontrado');
      for (const n of datos.rows) {
        if (n.estado === 'baja' || !n.con_domicilio) {
          throw new BadRequestException('Solo se asignan notarios activos con domicilio');
        }
      }
      const tieneA = await c.query(
        'SELECT 1 FROM asignacion_detalle WHERE lote_id = $1 AND notario_id = $2 LIMIT 1',
        [id, dto.notarioA],
      );
      const tieneB = await c.query(
        'SELECT 1 FROM asignacion_detalle WHERE lote_id = $1 AND notario_id = $2 LIMIT 1',
        [id, dto.notarioB],
      );
      if (!tieneA.rowCount && !tieneB.rowCount) {
        throw new BadRequestException('Ninguno de los dos tiene mesas en esta propuesta');
      }
      // Un solo UPDATE intercambia los dos (si B no tenía mesas, A queda libre).
      await c.query(
        `UPDATE asignacion_detalle SET notario_id = CASE WHEN notario_id = $2 THEN $3::uuid ELSE $2::uuid END
         WHERE lote_id = $1 AND notario_id IN ($2, $3)`,
        [id, dto.notarioA, dto.notarioB],
      );
      await this.recalcularDistancias(c, id, [dto.notarioA, dto.notarioB]);
      return { ok: true };
    });
  }

  /** Pasa una mesa a otro notario del mismo recinto, respetando 3 a 6 mesas. */
  async moverMesa(id: number, dto: MoverMesaDto) {
    const lote = await this.exigirBorrador(id);
    const min = Number(lote.parametros?.minMesas ?? 3);
    const max = Number(lote.parametros?.maxMesas ?? 6);
    return this.enTransaccion(async (c) => {
      const actual = await c.query(
        `SELECT d.notario_id, d.recinto_id, r.num_mesas
         FROM asignacion_detalle d JOIN recintos r ON r.id = d.recinto_id
         WHERE d.lote_id = $1 AND d.mesa_id = $2`,
        [id, dto.mesaId],
      );
      const destino = await c.query(
        `SELECT recinto_id, count(*)::int AS n FROM asignacion_detalle
         WHERE lote_id = $1 AND notario_id = $2 GROUP BY recinto_id`,
        [id, dto.notarioId],
      );
      const mesa = await c.query(
        `SELECT m.recinto_id FROM mesas m WHERE m.id = $1`,
        [dto.mesaId],
      );
      if (!mesa.rowCount) throw new NotFoundException('Mesa no encontrada');
      const recintoMesa = String(mesa.rows[0].recinto_id);

      if (destino.rowCount && String(destino.rows[0].recinto_id) !== recintoMesa) {
        throw new ConflictException('Un notario solo lleva mesas de un recinto: el destino tiene otro');
      }
      const nDestino = destino.rows[0]?.n ?? 0;
      if (nDestino + 1 > max) throw new ConflictException(`El notario destino ya tiene ${max} mesas`);

      if (actual.rowCount) {
        const origen = actual.rows[0];
        if (origen.notario_id === dto.notarioId) throw new BadRequestException('La mesa ya es de ese notario');
        const n = await c.query(
          'SELECT count(*)::int AS n FROM asignacion_detalle WHERE lote_id = $1 AND notario_id = $2',
          [id, origen.notario_id],
        );
        const restantes = n.rows[0].n - 1;
        if (restantes > 0 && restantes < min && Number(origen.num_mesas ?? 99) >= min) {
          throw new ConflictException(`El notario de origen quedaría con ${restantes} mesas (mínimo ${min})`);
        }
        await c.query(
          'UPDATE asignacion_detalle SET notario_id = $3 WHERE lote_id = $1 AND mesa_id = $2',
          [id, dto.mesaId, dto.notarioId],
        );
      } else {
        // Mesa que había quedado sin notario.
        await c.query(
          `INSERT INTO asignacion_detalle (lote_id, mesa_id, notario_id, recinto_id)
           VALUES ($1, $2, $3, $4)`,
          [id, dto.mesaId, dto.notarioId, recintoMesa],
        );
      }
      await this.recalcularDistancias(c, id, [dto.notarioId]);
      return { ok: true };
    });
  }

  // ------------------------------------------------------- confirmar / revertir

  async confirmar(id: number, actor: string) {
    await this.exigirBorrador(id);
    return this.enTransaccion(async (c) => {
      const snapshot = await this.fotoEstado(c);
      // Mesas: notario según la propuesta (las que no figuran quedan libres).
      await c.query('UPDATE mesas SET notario_id = NULL WHERE notario_id IS NOT NULL');
      await c.query(
        `UPDATE mesas m SET notario_id = d.notario_id
         FROM asignacion_detalle d WHERE d.lote_id = $1 AND d.mesa_id = m.id`,
        [id],
      );
      // Maletas: heredan el notario de su mesa.
      await c.query(
        `UPDATE maletas mt SET notario_id = m.notario_id, actualizada_en = now()
         FROM mesas m WHERE m.maleta_id = mt.id AND mt.notario_id IS DISTINCT FROM m.notario_id`,
      );
      // Notarios: recinto de la propuesta; los demás quedan sin recinto.
      await c.query(
        `UPDATE notarios n SET recinto_id = x.recinto_id,
           estado = CASE WHEN n.estado IN ('registrado', 'app_vinculada') THEN 'asignado' ELSE n.estado END,
           actualizado_en = now()
         FROM (SELECT DISTINCT notario_id, recinto_id FROM asignacion_detalle WHERE lote_id = $1) x
         WHERE x.notario_id = n.id`,
        [id],
      );
      await c.query(
        `UPDATE notarios n SET recinto_id = NULL,
           estado = CASE WHEN n.estado = 'asignado'
             THEN (CASE WHEN n.chofer_id IS NULL THEN 'registrado' ELSE 'app_vinculada' END)
             ELSE n.estado END,
           actualizado_en = now()
         WHERE n.recinto_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM asignacion_detalle d WHERE d.lote_id = $1 AND d.notario_id = n.id)`,
        [id],
      );
      await c.query(
        `UPDATE asignacion_lotes SET estado = 'confirmado', snapshot = $2,
           confirmado_por = $3, confirmado_en = now()
         WHERE id = $1`,
        [id, JSON.stringify(snapshot), actor],
      );
      this.log.log(`Asignación ${id} confirmada por ${actor}`);
      return { ok: true };
    });
  }

  async descartar(id: number) {
    await this.exigirBorrador(id);
    await this.db.pool.query(`UPDATE asignacion_lotes SET estado = 'descartado' WHERE id = $1`, [id]);
    return { ok: true };
  }

  /** Vuelve al estado anterior a la última asignación confirmada. */
  async revertir(id: number) {
    const lote = await this.obtenerLote(id);
    if (lote.estado !== 'confirmado') throw new ConflictException('Solo se revierte una asignación confirmada');
    const ultimo = await this.db.pool.query(
      `SELECT id FROM asignacion_lotes WHERE estado = 'confirmado' ORDER BY confirmado_en DESC LIMIT 1`,
    );
    if (Number(ultimo.rows[0]?.id) !== id) {
      throw new ConflictException('Solo se puede revertir la última asignación confirmada');
    }
    const foto = lote.snapshot as {
      notarios: Array<[string, string | null, string]>;
      mesas: Array<[string, string | null]>;
    };
    return this.enTransaccion(async (c) => {
      await c.query(
        `UPDATE notarios n SET recinto_id = x.recinto_id, estado = x.estado, actualizado_en = now()
         FROM unnest($1::uuid[], $2::bigint[], $3::text[]) AS x(id, recinto_id, estado)
         WHERE n.id = x.id AND n.estado <> 'baja'`,
        [foto.notarios.map((x) => x[0]), foto.notarios.map((x) => x[1]), foto.notarios.map((x) => x[2])],
      );
      await c.query('UPDATE mesas SET notario_id = NULL WHERE notario_id IS NOT NULL');
      await c.query(
        `UPDATE mesas m SET notario_id = x.notario_id
         FROM unnest($1::bigint[], $2::uuid[]) AS x(id, notario_id) WHERE m.id = x.id`,
        [foto.mesas.map((x) => x[0]), foto.mesas.map((x) => x[1])],
      );
      await c.query(
        `UPDATE maletas mt SET notario_id = m.notario_id, actualizada_en = now()
         FROM mesas m WHERE m.maleta_id = mt.id AND mt.notario_id IS DISTINCT FROM m.notario_id`,
      );
      await c.query(
        `UPDATE asignacion_lotes SET estado = 'revertido', revertido_en = now() WHERE id = $1`,
        [id],
      );
      this.log.log(`Asignación ${id} revertida`);
      return { ok: true };
    });
  }

  /** CSV (abre en Excel) con una fila por mesa: notario, recinto, mesa y maleta. */
  async exportarCsv(id: number): Promise<string> {
    await this.obtenerLote(id);
    const r = await this.db.pool.query(
      `SELECT n.ci, n.apellidos, n.nombres, n.telefono, n.provincia AS provincia_notario,
              r.codigo, r.nombre AS recinto, r.municipio, r.provincia, m.numero AS mesa,
              mt.codigo_qr AS maleta, round(d.distancia_km::numeric, 2) AS distancia_km
       FROM asignacion_detalle d
       JOIN notarios n ON n.id = d.notario_id
       JOIN recintos r ON r.id = d.recinto_id
       JOIN mesas m ON m.id = d.mesa_id
       LEFT JOIN maletas mt ON mt.id = m.maleta_id
       WHERE d.lote_id = $1
       ORDER BY n.apellidos, n.nombres, m.numero`,
      [id],
    );
    const columnas = [
      'ci', 'apellidos', 'nombres', 'telefono', 'provincia_notario', 'codigo', 'recinto',
      'municipio', 'provincia', 'mesa', 'maleta', 'distancia_km',
    ];
    const celda = (v: unknown) => {
      const t = v == null ? '' : String(v);
      return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const lineas = [
      'CI;Apellidos;Nombres;Teléfono;Provincia del notario;Código recinto;Recinto;Municipio;Provincia;Mesa;Maleta (QR);Distancia km',
      ...r.rows.map((f) => columnas.map((k) => celda(f[k])).join(';')),
    ];
    return '\uFEFF' + lineas.join('\r\n');
  }

  // ------------------------------------------------------- apoyo

  private async filasLote(id: number): Promise<FilaDetalle[]> {
    const r = await this.db.pool.query(
      `SELECT d.notario_id, n.ci, n.nombres || ' ' || n.apellidos AS nombre, n.telefono,
              n.provincia AS notario_provincia, n.municipio AS notario_municipio,
              n.domicilio_lat, n.domicilio_lon,
              d.recinto_id, r.codigo AS recinto_codigo, r.nombre AS recinto_nombre,
              r.provincia AS recinto_provincia, r.latitud AS recinto_lat, r.longitud AS recinto_lon,
              max(d.distancia_km) AS distancia_km,
              array_agg(m.numero ORDER BY m.numero) AS mesas,
              array_agg(m.id ORDER BY m.numero) AS mesa_ids
       FROM asignacion_detalle d
       JOIN notarios n ON n.id = d.notario_id
       JOIN recintos r ON r.id = d.recinto_id
       JOIN mesas m ON m.id = d.mesa_id
       WHERE d.lote_id = $1
       GROUP BY d.notario_id, n.id, d.recinto_id, r.id
       ORDER BY n.apellidos, n.nombres`,
      [id],
    );
    return r.rows;
  }

  private metricasDeFilas(filas: FilaDetalle[], faltantes: Array<{ mesas: number[] }>, reserva: number) {
    const d = filas.map((f) => Number(f.distancia_km ?? 0)).sort((a, b) => a - b);
    const carga: Record<string, number> = {};
    for (const f of filas) carga[f.mesas.length] = (carga[f.mesas.length] ?? 0) + 1;
    const sinNotario = faltantes.reduce((s, x) => s + x.mesas.length, 0);
    const asignadas = filas.reduce((s, f) => s + f.mesas.length, 0);
    return {
      notariosAsignados: filas.length,
      notariosReserva: reserva,
      mesasAsignadas: asignadas,
      mesasSinNotario: sinNotario,
      distanciaPromedioKm: d.length ? Math.round((d.reduce((s, x) => s + x, 0) / d.length) * 100) / 100 : 0,
      distanciaMaximaKm: d.length ? d[d.length - 1] : 0,
      fueraDeProvincia: filas.filter(
        (f) => f.notario_provincia && f.recinto_provincia && f.notario_provincia !== f.recinto_provincia,
      ).length,
      cargaPorNotario: carga,
    };
  }

  private async recalcularDistancias(c: PoolClient, loteId: number, notarios: string[]) {
    await c.query(
      `UPDATE asignacion_detalle d SET recinto_id = m.recinto_id,
         distancia_km = round((ST_Distance(n.domicilio, r.posicion) / 1000)::numeric, 2)
       FROM mesas m, notarios n, recintos r
       WHERE d.lote_id = $1 AND d.notario_id = ANY($2::uuid[])
         AND m.id = d.mesa_id AND n.id = d.notario_id AND r.id = m.recinto_id`,
      [loteId, notarios],
    );
  }

  private async fotoEstado(c: PoolClient) {
    const [n, m] = await Promise.all([
      c.query(`SELECT id, recinto_id, estado FROM notarios WHERE estado <> 'baja'`),
      c.query(`SELECT id, notario_id FROM mesas WHERE notario_id IS NOT NULL`),
    ]);
    return {
      notarios: n.rows.map((x) => [x.id, x.recinto_id, x.estado]),
      mesas: m.rows.map((x) => [x.id, x.notario_id]),
    };
  }

  private async obtenerLote(id: number) {
    const r = await this.db.pool.query('SELECT * FROM asignacion_lotes WHERE id = $1', [id]);
    if (!r.rows[0]) throw new NotFoundException(`La propuesta ${id} no existe`);
    return r.rows[0];
  }

  private async exigirBorrador(id: number) {
    const lote = await this.obtenerLote(id);
    if (lote.estado !== 'borrador') {
      throw new ConflictException(`La propuesta está ${lote.estado}: ya no se puede modificar`);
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
