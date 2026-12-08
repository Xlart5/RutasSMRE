import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';
import { firmaValida } from '../maletas/maletas.service';
import { CHECKLIST_RECINTO, CLAVES_CHECKLIST } from './checklist';
import {
  CambiarMesasRecintoDto,
  DepurarRecintoDto,
  HabilitarRecintoDto,
  ReasignarRecintoDto,
  VerificarRecintoDto,
} from './dto/recinto.dto';
import { ESQUEMA_RECINTOS } from './esquema-recintos';

export type FiltrosRecintos = {
  q?: string;
  estado?: string;
  circunscripcion?: number;
  municipio?: string;
  page?: number;
  limit?: number;
};

const MIMES_FOTO: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Distancia en metros entre dos puntos (haversine). */
function distanciaM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6_371_000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

/**
 * Verificación previa de recintos (la hacen los notarios en el lugar) y su
 * depuración: un recinto que no cumple se descarta y sus mesas, maletas y
 * notarios pasan a otro recinto.
 */
@Injectable()
export class RecintosService implements OnModuleInit {
  private readonly log = new Logger(RecintosService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(ESQUEMA_RECINTOS);
      this.log.log('Esquema de verificación de recintos verificado');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar el esquema de recintos: ${e?.message}`);
    }
  }

  checklist() {
    return CHECKLIST_RECINTO;
  }

  // ------------------------------------------------------------- consulta

  async listar(f: FiltrosRecintos) {
    const where = [`r.tipo = 'recinto'`];
    const vals: unknown[] = [];
    const p = (v: unknown) => {
      vals.push(v);
      return `$${vals.length}`;
    };
    if (f.q?.trim()) {
      const like = p(`%${f.q.trim()}%`);
      where.push(`(r.codigo ILIKE ${like} OR r.nombre ILIKE ${like})`);
    }
    if (f.estado) where.push(`r.estado_verificacion = ${p(f.estado)}`);
    if (f.circunscripcion) where.push(`r.circunscripcion = ${p(f.circunscripcion)}`);
    if (f.municipio) where.push(`r.municipio = ${p(f.municipio)}`);

    const limit = Math.min(Math.max(Number(f.limit) || 50, 1), 200);
    const page = Math.max(Number(f.page) || 1, 1);
    const filtro = `WHERE ${where.join(' AND ')}`;
    const nFiltro = vals.length;

    const [filas, total] = await Promise.all([
      this.db.pool.query(
        `SELECT r.id, r.codigo, r.nombre, r.municipio, r.provincia, r.circunscripcion,
                r.latitud, r.longitud, r.num_mesas, r.estado_verificacion,
                r.verificado_por, r.verificado_en, r.motivo_depuracion,
                rr.codigo AS reemplazo_codigo, rr.nombre AS reemplazo_nombre,
                (SELECT count(*)::int FROM notarios n WHERE n.recinto_id = r.id AND n.estado <> 'baja') AS notarios,
                (SELECT count(*)::int FROM maletas m WHERE m.recinto_id = r.id
                   AND m.estado IN ('en_recinto', 'en_retorno', 'en_cdl')) AS maletas,
                (SELECT count(*)::int FROM recinto_verificaciones v WHERE v.recinto_id = r.id) AS verificaciones
         FROM recintos r
         LEFT JOIN recintos rr ON rr.id = r.recinto_reemplazo_id
         ${filtro}
         ORDER BY CASE r.estado_verificacion WHEN 'observado' THEN 0 WHEN 'depurado' THEN 1
                    WHEN 'pendiente' THEN 2 ELSE 3 END, r.nombre
         LIMIT ${p(limit)} OFFSET ${p((page - 1) * limit)}`,
        vals,
      ),
      this.db.pool.query(
        `SELECT count(*)::int AS total FROM recintos r ${filtro}`,
        vals.slice(0, nFiltro),
      ),
    ]);
    return { items: filas.rows, total: total.rows[0].total, page, limit };
  }

  async resumen() {
    const r = await this.db.pool.query(`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE estado_verificacion = 'pendiente')::int AS pendiente,
             count(*) FILTER (WHERE estado_verificacion = 'habilitado')::int AS habilitado,
             count(*) FILTER (WHERE estado_verificacion = 'observado')::int AS observado,
             count(*) FILTER (WHERE estado_verificacion = 'depurado')::int AS depurado
      FROM recintos WHERE tipo = 'recinto'`);
    return r.rows[0];
  }

  async mapa() {
    const r = await this.db.pool.query(`
      SELECT id, codigo, nombre, latitud AS lat, longitud AS lon, estado_verificacion AS estado
      FROM recintos
      WHERE tipo = 'recinto' AND latitud IS NOT NULL AND longitud IS NOT NULL`);
    return r.rows;
  }

  async detalle(id: number) {
    const recinto = await this.recinto(id);
    const [verificaciones, eventos, notarios, conteos] = await Promise.all([
      this.db.pool.query(
        `SELECT v.id, v.cumple, v.checklist, v.observaciones, v.distancia_m, v.actor,
                v.creado_en, jsonb_array_length(v.fotos) AS fotos,
                n.nombres || ' ' || n.apellidos AS notario
         FROM recinto_verificaciones v
         LEFT JOIN notarios n ON n.id = v.notario_id
         WHERE v.recinto_id = $1 ORDER BY v.creado_en DESC`,
        [id],
      ),
      this.db.pool.query(
        `SELECT tipo, estado_anterior, estado_nuevo, actor, detalle, creado_en
         FROM recinto_eventos WHERE recinto_id = $1 ORDER BY creado_en DESC LIMIT 100`,
        [id],
      ),
      this.db.pool.query(
        `SELECT id, ci, nombres, apellidos, telefono, estado, (chofer_id IS NOT NULL) AS app
         FROM notarios WHERE recinto_id = $1 AND estado <> 'baja' ORDER BY apellidos`,
        [id],
      ),
      this.db.pool.query(
        `SELECT (SELECT count(*)::int FROM maletas WHERE recinto_id = $1
                   AND estado IN ('en_recinto', 'en_retorno', 'en_cdl')) AS maletas,
                (SELECT count(*)::int FROM mesas WHERE recinto_id = $1) AS mesas`,
        [id],
      ),
    ]);
    return {
      ...recinto,
      ...conteos.rows[0],
      checklist: CHECKLIST_RECINTO,
      verificaciones: verificaciones.rows,
      eventos: eventos.rows,
      notarios: notarios.rows,
    };
  }

  /**
   * Recintos cercanos que pueden recibir las mesas de uno depurado: primero
   * los habilitados, luego los pendientes; nunca observados ni depurados.
   */
  async sugerencias(id: number) {
    const origen = await this.recinto(id);
    if (origen.latitud == null || origen.longitud == null) {
      throw new BadRequestException('El recinto no tiene coordenadas para buscar cercanos');
    }
    const r = await this.db.pool.query(
      `SELECT r.id, r.codigo, r.nombre, r.municipio, r.estado_verificacion,
              round((ST_Distance(r.posicion, o.posicion) / 1000)::numeric, 2)::float AS distancia_km,
              (SELECT count(*)::int FROM maletas m WHERE m.recinto_id = r.id) AS maletas
       FROM recintos r, recintos o
       WHERE o.id = $1 AND r.id <> o.id AND r.tipo = 'recinto' AND r.activo
         AND r.posicion IS NOT NULL
         AND r.estado_verificacion IN ('habilitado', 'pendiente')
       ORDER BY (r.estado_verificacion = 'habilitado') DESC, r.posicion <-> o.posicion
       LIMIT 3`,
      [id],
    );
    return r.rows;
  }

  async foto(verificacionId: number, indice: number) {
    const r = await this.db.pool.query(
      'SELECT fotos FROM recinto_verificaciones WHERE id = $1',
      [verificacionId],
    );
    const foto = r.rows[0]?.fotos?.[indice];
    if (!foto) throw new NotFoundException('Foto no encontrada');
    const buffer = await this.storage.leer(foto.key);
    if (!buffer) throw new NotFoundException('El archivo de la foto no está disponible');
    return { buffer, mime: foto.mime as string };
  }

  // ------------------------------------------------------- app del notario

  /** Recinto asignado al notario dueño del dispositivo, con su última verificación. */
  async miRecinto(choferId: string) {
    const notario = await this.notarioDelDispositivo(choferId);
    if (!notario.recinto_id) {
      return { notario, recinto: null, ultimaVerificacion: null, checklist: CHECKLIST_RECINTO };
    }
    const [recinto, ultima, radio, mesas] = await Promise.all([
      this.recinto(Number(notario.recinto_id)),
      this.db.pool.query(
        `SELECT id, cumple, checklist, observaciones, creado_en
         FROM recinto_verificaciones WHERE recinto_id = $1 AND notario_id = $2
         ORDER BY creado_en DESC LIMIT 1`,
        [notario.recinto_id, notario.id],
      ),
      this.radioVerificacion(),
      this.db.pool.query(
        `SELECT m.numero, mt.codigo_qr AS maleta
         FROM mesas m LEFT JOIN maletas mt ON mt.id = m.maleta_id
         WHERE m.notario_id = $1 ORDER BY m.numero`,
        [notario.id],
      ),
    ]);
    return {
      notario,
      recinto,
      misMesas: mesas.rows,
      ultimaVerificacion: ultima.rows[0] ?? null,
      checklist: CHECKLIST_RECINTO,
      radioMetros: radio,
    };
  }

  async verificar(
    recintoId: number,
    choferId: string,
    dto: VerificarRecintoDto,
    fotos: Express.Multer.File[] = [],
  ) {
    const notario = await this.notarioDelDispositivo(choferId);
    if (Number(notario.recinto_id) !== recintoId) {
      throw new ForbiddenException('Solo puede verificar el recinto que tiene asignado');
    }
    const recinto = await this.recinto(recintoId);
    if (recinto.estado_verificacion === 'depurado') {
      throw new ConflictException('Este recinto ya fue depurado');
    }

    const checklist = this.leerChecklist(dto.checklist);

    let distancia: number | null = null;
    if (recinto.latitud != null && recinto.longitud != null) {
      const radio = await this.radioVerificacion();
      distancia = Math.round(distanciaM(dto.latitud, dto.longitud, recinto.latitud, recinto.longitud));
      if (distancia > radio) {
        throw new BadRequestException(
          `Está a ${distancia} m del recinto. Debe estar a menos de ${radio} m para verificarlo.`,
        );
      }
    }

    for (const f of fotos) {
      if (!MIMES_FOTO[f.mimetype] || !firmaValida(f.buffer, f.mimetype)) {
        throw new BadRequestException('Las fotos deben ser JPG, PNG o WEBP');
      }
    }
    const guardadas: Array<{ key: string; mime: string }> = [];
    for (const [i, f] of fotos.entries()) {
      const key = `recintos/${recintoId}/verificacion-${Date.now()}-${i}.${MIMES_FOTO[f.mimetype]}`;
      await this.storage.guardar(key, f.buffer, f.mimetype);
      guardadas.push({ key, mime: f.mimetype });
    }

    const actor = `${notario.nombres} ${notario.apellidos}`.trim();
    const nuevoEstado =
      dto.cumple && recinto.estado_verificacion === 'pendiente'
        ? 'habilitado'
        : !dto.cumple && ['pendiente', 'habilitado'].includes(recinto.estado_verificacion)
          ? 'observado'
          : recinto.estado_verificacion;

    return this.enTransaccion(async (c) => {
      const v = await c.query(
        `INSERT INTO recinto_verificaciones
           (recinto_id, notario_id, checklist, cumple, observaciones, fotos,
            latitud, longitud, distancia_m, actor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, creado_en`,
        [
          recintoId,
          notario.id,
          JSON.stringify(checklist),
          dto.cumple,
          dto.observaciones || null,
          JSON.stringify(guardadas),
          dto.latitud,
          dto.longitud,
          distancia,
          actor,
        ],
      );
      await c.query(
        `UPDATE recintos SET estado_verificacion = $2, verificado_por = $3,
           verificado_en = now(), actualizado_en = now()
         WHERE id = $1`,
        [recintoId, nuevoEstado, actor],
      );
      await this.evento(c, recintoId, 'verificacion', recinto.estado_verificacion, nuevoEstado, actor, {
        verificacionId: v.rows[0].id,
        cumple: dto.cumple,
        fallas: Object.entries(checklist).filter(([, ok]) => !ok).map(([k]) => k),
        distanciaM: distancia,
        fotos: guardadas.length,
      });
      return {
        verificacionId: v.rows[0].id,
        estadoRecinto: nuevoEstado,
        distanciaM: distancia,
        mensaje: dto.cumple
          ? 'Verificación registrada: el recinto cumple las condiciones.'
          : 'Verificación registrada. El recinto queda observado hasta que el TED decida si se depura.',
      };
    });
  }

  // ------------------------------------------------------- administración

  async habilitar(id: number, dto: HabilitarRecintoDto, actor: string) {
    const recinto = await this.recinto(id);
    if (recinto.estado_verificacion === 'habilitado') {
      throw new ConflictException('El recinto ya está habilitado');
    }
    const tipo = recinto.estado_verificacion === 'depurado' ? 'rehabilitado' : 'habilitado';
    return this.enTransaccion(async (c) => {
      await c.query(
        `UPDATE recintos SET estado_verificacion = 'habilitado', motivo_depuracion = NULL,
           recinto_reemplazo_id = NULL, verificado_por = $2, verificado_en = now(),
           actualizado_en = now()
         WHERE id = $1`,
        [id, actor],
      );
      await this.evento(c, id, tipo, recinto.estado_verificacion, 'habilitado', actor, {
        observaciones: dto.observaciones ?? null,
      });
      return this.recinto(id, c);
    });
  }

  async depurar(id: number, dto: DepurarRecintoDto, actor: string) {
    const recinto = await this.recinto(id);
    if (recinto.estado_verificacion === 'depurado') {
      throw new ConflictException('El recinto ya está depurado');
    }
    return this.enTransaccion(async (c) => {
      await c.query(
        `UPDATE recintos SET estado_verificacion = 'depurado', motivo_depuracion = $2,
           actualizado_en = now()
         WHERE id = $1`,
        [id, dto.motivo],
      );
      await this.evento(c, id, 'depurado', recinto.estado_verificacion, 'depurado', actor, {
        motivo: dto.motivo,
      });
      this.log.log(`Recinto ${recinto.codigo} depurado por ${actor}`);
      return this.recinto(id, c);
    });
  }

  /**
   * Mueve todo lo que dependía de un recinto depurado (maletas, mesas y
   * notarios) a otro recinto no depurado. Las mesas se renumeran a
   * continuación de las del destino.
   */
  async reasignar(id: number, dto: ReasignarRecintoDto, actor: string) {
    if (dto.destinoId === id) {
      throw new BadRequestException('El destino debe ser otro recinto');
    }
    const origen = await this.recinto(id);
    if (origen.estado_verificacion !== 'depurado') {
      throw new ConflictException('Solo se reasigna un recinto depurado');
    }
    const destino = await this.recinto(dto.destinoId);
    if (!['habilitado', 'pendiente'].includes(destino.estado_verificacion)) {
      throw new ConflictException(
        `El recinto destino está ${destino.estado_verificacion}: elija uno habilitado o pendiente`,
      );
    }

    return this.enTransaccion(async (c) => {
      const maletas = await c.query(
        'UPDATE maletas SET recinto_id = $2, actualizada_en = now() WHERE recinto_id = $1',
        [id, dto.destinoId],
      );
      const mesas = await c.query(
        `WITH base AS (SELECT COALESCE(max(numero), 0) AS n FROM mesas WHERE recinto_id = $2),
              orden AS (SELECT id, row_number() OVER (ORDER BY numero) AS k FROM mesas WHERE recinto_id = $1)
         UPDATE mesas m SET recinto_id = $2, numero = base.n + orden.k
         FROM base, orden WHERE m.id = orden.id`,
        [id, dto.destinoId],
      );
      const notarios = await c.query(
        'UPDATE notarios SET recinto_id = $2, actualizado_en = now() WHERE recinto_id = $1',
        [id, dto.destinoId],
      );
      await c.query(
        'UPDATE recintos SET recinto_reemplazo_id = $2, actualizado_en = now() WHERE id = $1',
        [id, dto.destinoId],
      );
      const detalle = {
        maletas: maletas.rowCount ?? 0,
        mesas: mesas.rowCount ?? 0,
        notarios: notarios.rowCount ?? 0,
      };
      await this.evento(c, id, 'reasignacion_salida', 'depurado', 'depurado', actor, {
        ...detalle,
        destino: { id: destino.id, codigo: destino.codigo, nombre: destino.nombre },
      });
      await this.evento(c, dto.destinoId, 'reasignacion_entrada', destino.estado_verificacion,
        destino.estado_verificacion, actor, {
          ...detalle,
          origen: { id: origen.id, codigo: origen.codigo, nombre: origen.nombre },
        });
      this.log.log(
        `Recinto ${origen.codigo} reasignado a ${destino.codigo}: ${detalle.maletas} maletas, ` +
          `${detalle.mesas} mesas, ${detalle.notarios} notarios`,
      );
      return { ...detalle, destino: { id: destino.id, codigo: destino.codigo, nombre: destino.nombre } };
    });
  }

  /**
   * Cambia cuántas maletas (una por mesa) recibe el recinto. Al subir se
   * crean las mesas que falten; al bajar se quitan las últimas, siempre que
   * no tengan maleta ni notario asignados.
   */
  async cambiarMesas(id: number, numMesas: number, actor: string) {
    return this.enTransaccion(async (c) => {
      const r = await c.query(
        `SELECT id, codigo, num_mesas, estado_verificacion FROM recintos
         WHERE id = $1 AND tipo = 'recinto' FOR UPDATE`,
        [id],
      );
      const recinto = r.rows[0];
      if (!recinto) throw new NotFoundException(`El recinto ${id} no existe`);
      if (recinto.estado_verificacion === 'depurado') {
        throw new ConflictException('El recinto está depurado: reasigne sus maletas a otro recinto');
      }
      const anterior: number | null = recinto.num_mesas;
      if (anterior === numMesas) return this.recinto(id, c);

      const ocupadas = await c.query(
        `SELECT m.numero FROM mesas m
         WHERE m.recinto_id = $1 AND m.numero > $2
           AND (m.maleta_id IS NOT NULL OR m.notario_id IS NOT NULL
                OR EXISTS (SELECT 1 FROM maletas mt WHERE mt.mesa_id = m.id))
         ORDER BY m.numero`,
        [id, numMesas],
      );
      if (ocupadas.rowCount) {
        const nums = ocupadas.rows.map((x) => x.numero).join(', ');
        throw new ConflictException(
          `No se puede bajar a ${numMesas}: la mesa ${nums} ya tiene maleta o notario asignado`,
        );
      }
      const quitadas = await c.query('DELETE FROM mesas WHERE recinto_id = $1 AND numero > $2', [id, numMesas]);
      const creadas = await c.query(
        `INSERT INTO mesas (recinto_id, numero)
         SELECT $1, g.n FROM generate_series(1, $2::int) AS g(n)
         ON CONFLICT (recinto_id, numero) DO NOTHING`,
        [id, numMesas],
      );
      await c.query('UPDATE recintos SET num_mesas = $2, actualizado_en = now() WHERE id = $1', [id, numMesas]);
      await this.evento(c, id, 'maletas', recinto.estado_verificacion, recinto.estado_verificacion, actor, {
        anterior,
        nuevo: numMesas,
        mesasCreadas: creadas.rowCount ?? 0,
        mesasQuitadas: quitadas.rowCount ?? 0,
      });
      this.log.log(`Recinto ${recinto.codigo}: maletas ${anterior ?? '—'} → ${numMesas} (${actor})`);
      return this.recinto(id, c);
    });
  }

  // ------------------------------------------------------------- apoyo

  private async recinto(id: number, c?: PoolClient) {
    const r = await (c ?? this.db.pool).query(
      `SELECT r.id, r.codigo, r.nombre, r.direccion, r.municipio, r.provincia,
              r.circunscripcion, r.latitud, r.longitud, r.num_mesas,
              r.estado_verificacion, r.motivo_depuracion, r.verificado_por, r.verificado_en,
              r.recinto_reemplazo_id, rr.codigo AS reemplazo_codigo, rr.nombre AS reemplazo_nombre
       FROM recintos r LEFT JOIN recintos rr ON rr.id = r.recinto_reemplazo_id
       WHERE r.id = $1 AND r.tipo = 'recinto'`,
      [id],
    );
    if (!r.rows[0]) throw new NotFoundException(`El recinto ${id} no existe`);
    return r.rows[0];
  }

  private async notarioDelDispositivo(choferId: string) {
    const r = await this.db.pool.query(
      `SELECT id, ci, nombres, apellidos, recinto_id, estado
       FROM notarios WHERE chofer_id = $1 AND estado <> 'baja'`,
      [choferId],
    );
    if (!r.rows[0]) {
      throw new ForbiddenException(
        'Este teléfono no está vinculado a un notario. Comuníquese con el administrador.',
      );
    }
    return r.rows[0];
  }

  private async radioVerificacion(): Promise<number> {
    const r = await this.db.pool.query(
      `SELECT valor FROM config_logistica WHERE clave = 'verificacion_radio_m'`,
    );
    return Number(r.rows[0]?.valor ?? 300);
  }

  private leerChecklist(texto: string): Record<string, boolean> {
    let datos: unknown;
    try {
      datos = JSON.parse(texto);
    } catch {
      throw new BadRequestException('checklist no es un JSON válido');
    }
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
      throw new BadRequestException('checklist debe ser un objeto {clave: true|false}');
    }
    const salida: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(datos)) {
      if (!CLAVES_CHECKLIST.has(k)) throw new BadRequestException(`Condición desconocida: ${k}`);
      if (typeof v !== 'boolean') throw new BadRequestException(`La condición ${k} debe ser true o false`);
      salida[k] = v;
    }
    const faltan = [...CLAVES_CHECKLIST].filter((k) => !(k in salida));
    if (faltan.length) {
      throw new BadRequestException(`Faltan condiciones por revisar: ${faltan.join(', ')}`);
    }
    return salida;
  }

  private async evento(
    c: PoolClient,
    recintoId: number,
    tipo: string,
    anterior: string | null,
    nuevo: string | null,
    actor: string,
    detalle: Record<string, unknown>,
  ) {
    await c.query(
      `INSERT INTO recinto_eventos (recinto_id, tipo, estado_anterior, estado_nuevo, actor, detalle)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [recintoId, tipo, anterior, nuevo, actor, JSON.stringify(detalle)],
    );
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
