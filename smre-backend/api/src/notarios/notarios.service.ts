import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DatabaseService } from '../database/database.service';
import {
  ActualizarNotarioDto,
  CrearNotarioDto,
  ImportarNotariosDto,
} from './dto/notario.dto';
import { ESQUEMA_NOTARIOS } from './esquema-notarios';

export type FiltrosNotarios = {
  q?: string;
  provincia?: string;
  municipio?: string;
  estado?: string;
  recintoId?: number;
  circunscripcion?: number;
  sinDomicilio?: boolean;
  conApp?: boolean;
  page?: number;
  limit?: number;
};

/** Datos del dispositivo recién registrado que sirven para crear/vincular al notario. */
export type DispositivoParaVincular = {
  id: string;
  choferId: string;
  carnet: string | null;
  nombre: string;
  circunscripcion: number;
  municipio: string;
  provincia: string;
  nombres?: string;
  apellidos?: string;
  telefono?: string | null;
  correo?: string | null;
  domicilioDireccion?: string | null;
  domicilioLat?: number | null;
  domicilioLon?: number | null;
};

export type ResultadoVinculo = {
  notarioId: string | null;
  vinculado: boolean;
  mensaje: string;
};

/** Columnas de la tabla y el campo del DTO que las alimenta. */
const CAMPOS: Array<[keyof ActualizarNotarioDto, string]> = [
  ['ci', 'ci'],
  ['nombres', 'nombres'],
  ['apellidos', 'apellidos'],
  ['telefono', 'telefono'],
  ['correo', 'correo'],
  ['domicilioDireccion', 'domicilio_direccion'],
  ['provincia', 'provincia'],
  ['municipio', 'municipio'],
  ['circunscripcion', 'circunscripcion'],
  ['recintoId', 'recinto_id'],
  ['estado', 'estado'],
  ['observaciones', 'observaciones'],
];

const SELECT_NOTARIO = `
  SELECT n.id, n.ci, n.nombres, n.apellidos, n.telefono, n.correo,
         n.domicilio_direccion, n.domicilio_lat, n.domicilio_lon,
         n.provincia, n.municipio, n.circunscripcion, n.recinto_id,
         r.codigo AS recinto_codigo, r.nombre AS recinto_nombre,
         n.chofer_id, n.dispositivo_id, (n.chofer_id IS NOT NULL) AS app_vinculada,
         n.estado, n.observaciones, n.creado_por, n.creado_en, n.actualizado_en
  FROM notarios n
  LEFT JOIN recintos r ON r.id = n.recinto_id`;

/**
 * Notarios electorales: son quienes llevan la app móvil y viajan con sus
 * maletas. El registro lo hace el administrador (uno por uno o por
 * importación) o el propio notario al instalar la app; ambos caminos se unen
 * por el CI.
 */
@Injectable()
export class NotariosService implements OnModuleInit {
  private readonly log = new Logger(NotariosService.name);

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(ESQUEMA_NOTARIOS);
      this.log.log('Esquema de notarios verificado');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar el esquema de notarios: ${e?.message}`);
    }
  }

  // ----------------------------------------------------------------- consulta

  async listar(f: FiltrosNotarios) {
    const where: string[] = [];
    const vals: unknown[] = [];
    const p = (v: unknown) => {
      vals.push(v);
      return `$${vals.length}`;
    };

    if (f.q?.trim()) {
      const like = p(`%${f.q.trim()}%`);
      where.push(
        `(n.ci ILIKE ${like} OR n.nombres ILIKE ${like} OR n.apellidos ILIKE ${like}
          OR (n.nombres || ' ' || n.apellidos) ILIKE ${like} OR n.telefono ILIKE ${like})`,
      );
    }
    if (f.provincia) where.push(`n.provincia = ${p(f.provincia)}`);
    if (f.municipio) where.push(`n.municipio = ${p(f.municipio)}`);
    if (f.estado) where.push(`n.estado = ${p(f.estado)}`);
    else where.push(`n.estado <> 'baja'`);
    if (f.recintoId) where.push(`n.recinto_id = ${p(f.recintoId)}`);
    if (f.circunscripcion) where.push(`n.circunscripcion = ${p(f.circunscripcion)}`);
    if (f.sinDomicilio) where.push('n.domicilio IS NULL');
    if (f.conApp === true) where.push('n.chofer_id IS NOT NULL');
    if (f.conApp === false) where.push('n.chofer_id IS NULL');

    const limit = Math.min(Math.max(Number(f.limit) || 50, 1), 200);
    const page = Math.max(Number(f.page) || 1, 1);
    const filtro = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [filas, total] = await Promise.all([
      this.db.pool.query(
        `${SELECT_NOTARIO} ${filtro}
         ORDER BY n.apellidos, n.nombres
         LIMIT ${p(limit)} OFFSET ${p((page - 1) * limit)}`,
        vals,
      ),
      this.db.pool.query(
        `SELECT count(*)::int AS total FROM notarios n ${filtro}`,
        vals.slice(0, vals.length - 2),
      ),
    ]);
    return { items: filas.rows, total: total.rows[0].total, page, limit };
  }

  async resumen() {
    const [totales, porProvincia] = await Promise.all([
      this.db.pool.query(`
        SELECT count(*) FILTER (WHERE estado <> 'baja')::int AS total,
               count(*) FILTER (WHERE estado <> 'baja' AND chofer_id IS NOT NULL)::int AS con_app,
               count(*) FILTER (WHERE estado <> 'baja' AND domicilio IS NULL)::int AS sin_domicilio,
               count(*) FILTER (WHERE estado <> 'baja' AND recinto_id IS NOT NULL)::int AS con_recinto,
               count(*) FILTER (WHERE estado = 'baja')::int AS baja
        FROM notarios`),
      this.db.pool.query(`
        SELECT COALESCE(provincia, 'Sin provincia') AS provincia, count(*)::int AS total
        FROM notarios WHERE estado <> 'baja'
        GROUP BY 1 ORDER BY 2 DESC`),
    ]);
    return { ...totales.rows[0], porProvincia: porProvincia.rows };
  }

  /** Puntos livianos para el mapa de domicilios (todos, sin paginar). */
  async mapa() {
    const r = await this.db.pool.query(`
      SELECT id, nombres || ' ' || apellidos AS nombre, ci,
             domicilio_lat AS lat, domicilio_lon AS lon,
             estado, provincia, municipio, (chofer_id IS NOT NULL) AS app
      FROM notarios
      WHERE domicilio IS NOT NULL AND estado <> 'baja'`);
    return r.rows;
  }

  async obtener(id: string) {
    const r = await this.db.pool.query(`${SELECT_NOTARIO} WHERE n.id = $1`, [id]);
    if (!r.rows[0]) throw new NotFoundException('Notario no encontrado');
    return r.rows[0];
  }

  // ----------------------------------------------------------------- escritura

  async crear(dto: CrearNotarioDto, actor: string) {
    this.validarDomicilio(dto.domicilioLat, dto.domicilioLon);
    if (dto.recintoId) await this.validarRecinto(dto.recintoId);
    try {
      const r = await this.db.pool.query(
        `INSERT INTO notarios
           (ci, nombres, apellidos, telefono, correo, domicilio_direccion,
            domicilio_lat, domicilio_lon, domicilio, provincia, municipio,
            circunscripcion, recinto_id, estado, observaciones, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7::float8, $8::float8,
                 CASE WHEN $7::float8 IS NULL THEN NULL
                      ELSE ST_SetSRID(ST_MakePoint($8::float8, $7::float8), 4326)::geography END,
                 $9, $10, $11, $12,
                 COALESCE($13, CASE WHEN $12::bigint IS NULL THEN 'registrado' ELSE 'asignado' END),
                 $14, $15)
         RETURNING id`,
        [
          dto.ci.toUpperCase(),
          dto.nombres,
          dto.apellidos ?? '',
          dto.telefono ?? null,
          dto.correo ?? null,
          dto.domicilioDireccion ?? null,
          dto.domicilioLat ?? null,
          dto.domicilioLon ?? null,
          dto.provincia ?? null,
          dto.municipio ?? null,
          dto.circunscripcion ?? null,
          dto.recintoId ?? null,
          dto.estado ?? null,
          dto.observaciones ?? null,
          actor,
        ],
      );
      return this.obtener(r.rows[0].id);
    } catch (e: any) {
      if (e?.code === '23505') {
        throw new ConflictException(`Ya existe un notario con CI ${dto.ci}`);
      }
      throw e;
    }
  }

  async actualizar(id: string, dto: ActualizarNotarioDto) {
    const sets: string[] = [];
    const vals: unknown[] = [id];
    const p = (v: unknown) => {
      vals.push(v);
      return `$${vals.length}`;
    };

    for (const [campo, columna] of CAMPOS) {
      if (dto[campo] === undefined) continue;
      const valor = campo === 'ci' ? String(dto.ci).toUpperCase() : dto[campo];
      sets.push(`${columna} = ${p(valor)}`);
    }

    const tocaDomicilio =
      dto.domicilioLat !== undefined || dto.domicilioLon !== undefined;
    if (tocaDomicilio) {
      this.validarDomicilio(dto.domicilioLat, dto.domicilioLon);
      const lat = p(dto.domicilioLat ?? null);
      const lon = p(dto.domicilioLon ?? null);
      sets.push(
        `domicilio_lat = ${lat}::float8`,
        `domicilio_lon = ${lon}::float8`,
        `domicilio = CASE WHEN ${lat}::float8 IS NULL THEN NULL
           ELSE ST_SetSRID(ST_MakePoint(${lon}::float8, ${lat}::float8), 4326)::geography END`,
      );
    }

    if (dto.recintoId) await this.validarRecinto(dto.recintoId);
    // Sin estado explícito, asignar/quitar el recinto mueve el estado.
    if (dto.recintoId !== undefined && dto.estado === undefined) {
      sets.push(
        dto.recintoId === null
          ? `estado = CASE WHEN estado = 'asignado'
               THEN (CASE WHEN chofer_id IS NULL THEN 'registrado' ELSE 'app_vinculada' END)
               ELSE estado END`
          : `estado = CASE WHEN estado IN ('registrado', 'app_vinculada') THEN 'asignado' ELSE estado END`,
      );
    }

    if (!sets.length) throw new BadRequestException('No hay cambios que guardar');
    sets.push('actualizado_en = now()');

    try {
      const r = await this.db.pool.query(
        `UPDATE notarios SET ${sets.join(', ')} WHERE id = $1 RETURNING id`,
        vals,
      );
      if (!r.rowCount) throw new NotFoundException('Notario no encontrado');
    } catch (e: any) {
      if (e?.code === '23505') {
        throw new ConflictException('Ya existe otro notario con ese CI');
      }
      throw e;
    }
    return this.obtener(id);
  }

  /** Baja lógica: el notario deja de contar, pero su historial se conserva. */
  async darDeBaja(id: string) {
    const r = await this.db.pool.query(
      `UPDATE notarios SET estado = 'baja', actualizado_en = now()
       WHERE id = $1 RETURNING id`,
      [id],
    );
    if (!r.rowCount) throw new NotFoundException('Notario no encontrado');
    return this.obtener(id);
  }

  /**
   * Libera el vínculo con el móvil (cambio de teléfono o vínculo equivocado).
   * El notario podrá registrar otro dispositivo con su CI.
   */
  async desvincularApp(id: string) {
    const r = await this.db.pool.query(
      `UPDATE notarios SET chofer_id = NULL, dispositivo_id = NULL,
         estado = CASE WHEN estado = 'app_vinculada' THEN 'registrado' ELSE estado END,
         actualizado_en = now()
       WHERE id = $1 RETURNING id`,
      [id],
    );
    if (!r.rowCount) throw new NotFoundException('Notario no encontrado');
    return this.obtener(id);
  }

  /**
   * Importación masiva con reporte por fila. Cada fila válida se crea o, si el
   * CI ya existe, se actualiza solo con los campos que trae.
   */
  async importar(dto: ImportarNotariosDto, actor: string) {
    const inicio = dto.filaInicial ?? 1;
    const errores: Array<{ fila: number; ci?: string; mensaje: string }> = [];
    let creados = 0;
    let actualizados = 0;
    const recintosValidos = await this.idsRecintos(dto.filas);

    for (const [i, cruda] of dto.filas.entries()) {
      const fila = inicio + i;
      const ci = typeof cruda.ci === 'string' ? cruda.ci : undefined;
      const obj = plainToInstance(CrearNotarioDto, cruda);
      const fallos = await validate(obj, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });
      if (fallos.length) {
        errores.push({
          fila,
          ci,
          mensaje: fallos
            .map((f) =>
              f.constraints?.whitelistValidation
                ? `columna "${f.property}" no reconocida`
                : Object.values(f.constraints ?? {}).join('; ') || `${f.property} inválido`,
            )
            .join('; '),
        });
        continue;
      }
      if ((obj.domicilioLat == null) !== (obj.domicilioLon == null)) {
        errores.push({ fila, ci, mensaje: 'Debe indicar latitud y longitud juntas' });
        continue;
      }
      if (obj.recintoId && !recintosValidos.has(Number(obj.recintoId))) {
        errores.push({ fila, ci, mensaje: `El recinto ${obj.recintoId} no existe o fue depurado` });
        continue;
      }

      try {
        const r = await this.db.pool.query(
          `INSERT INTO notarios
             (ci, nombres, apellidos, telefono, correo, domicilio_direccion,
              domicilio_lat, domicilio_lon, domicilio, provincia, municipio,
              circunscripcion, recinto_id, estado, creado_por)
           VALUES ($1, $2, COALESCE($3, ''), $4, $5, $6, $7::float8, $8::float8,
                   CASE WHEN $7::float8 IS NULL THEN NULL
                        ELSE ST_SetSRID(ST_MakePoint($8::float8, $7::float8), 4326)::geography END,
                   $9, $10, $11, $12,
                   CASE WHEN $12::bigint IS NULL THEN 'registrado' ELSE 'asignado' END, $13)
           ON CONFLICT (ci) DO UPDATE SET
             nombres = EXCLUDED.nombres,
             apellidos = COALESCE($3, notarios.apellidos),
             telefono = COALESCE(EXCLUDED.telefono, notarios.telefono),
             correo = COALESCE(EXCLUDED.correo, notarios.correo),
             domicilio_direccion = COALESCE(EXCLUDED.domicilio_direccion, notarios.domicilio_direccion),
             domicilio_lat = COALESCE(EXCLUDED.domicilio_lat, notarios.domicilio_lat),
             domicilio_lon = COALESCE(EXCLUDED.domicilio_lon, notarios.domicilio_lon),
             domicilio = COALESCE(EXCLUDED.domicilio, notarios.domicilio),
             provincia = COALESCE(EXCLUDED.provincia, notarios.provincia),
             municipio = COALESCE(EXCLUDED.municipio, notarios.municipio),
             circunscripcion = COALESCE(EXCLUDED.circunscripcion, notarios.circunscripcion),
             recinto_id = COALESCE(EXCLUDED.recinto_id, notarios.recinto_id),
             actualizado_en = now()
           RETURNING (xmax = 0) AS creado`,
          [
            obj.ci.toUpperCase(),
            obj.nombres,
            obj.apellidos ?? null,
            obj.telefono ?? null,
            obj.correo ?? null,
            obj.domicilioDireccion ?? null,
            obj.domicilioLat ?? null,
            obj.domicilioLon ?? null,
            obj.provincia ?? null,
            obj.municipio ?? null,
            obj.circunscripcion ?? null,
            obj.recintoId ?? null,
            actor,
          ],
        );
        if (r.rows[0].creado) creados++;
        else actualizados++;
      } catch (e: any) {
        errores.push({ fila, ci, mensaje: e?.message ?? 'Error al guardar' });
      }
    }

    this.log.log(
      `Importación de notarios por ${actor}: ${creados} nuevos, ${actualizados} actualizados, ${errores.length} con error`,
    );
    return { creados, actualizados, errores };
  }

  /**
   * Llamado al registrar el móvil. Une el dispositivo con el notario por CI:
   * - si el notario no existe, se crea con los datos que envía la app;
   * - si existe y no tiene móvil, se vincula y se completan los datos vacíos
   *   (lo cargado por el administrador manda);
   * - si ya tiene OTRO móvil, no se toca: el administrador debe desvincularlo.
   * Nunca lanza: un fallo aquí no debe impedir el registro del dispositivo.
   */
  async vincularDesdeDispositivo(d: DispositivoParaVincular): Promise<ResultadoVinculo> {
    const ci = (d.carnet ?? '').trim().toUpperCase();
    if (!ci) {
      return { notarioId: null, vinculado: false, mensaje: 'El registro no tiene CI' };
    }
    const lat = d.domicilioLat ?? null;
    const lon = d.domicilioLon ?? null;
    const conDomicilio = lat != null && lon != null;
    const nombres = d.nombres?.trim() || d.nombre.trim();
    const apellidos = d.nombres?.trim() ? d.apellidos?.trim() ?? '' : '';

    const cliente = await this.db.pool.connect();
    try {
      await cliente.query('BEGIN');
      const existente = await cliente.query(
        'SELECT id, chofer_id FROM notarios WHERE ci = $1 FOR UPDATE',
        [ci],
      );
      const fila = existente.rows[0];
      if (fila?.chofer_id && fila.chofer_id !== d.choferId) {
        await cliente.query('ROLLBACK');
        this.log.warn(`CI ${ci} ya está vinculado a otro móvil; no se reemplaza`);
        return {
          notarioId: fila.id,
          vinculado: false,
          mensaje:
            'Su CI ya está vinculado a otro teléfono. Pida al administrador que lo desvincule.',
        };
      }

      // El mismo teléfono registrado antes con otro CI: se libera ese vínculo.
      await cliente.query(
        `UPDATE notarios SET chofer_id = NULL, dispositivo_id = NULL,
           estado = CASE WHEN estado = 'app_vinculada' THEN 'registrado' ELSE estado END,
           actualizado_en = now()
         WHERE chofer_id = $1 AND ci <> $2`,
        [d.choferId, ci],
      );

      // $1..$11 comunes; nombres y apellidos solo se usan al crear.
      const comunes = [
        ci,
        d.telefono ?? null,
        d.correo ?? null,
        d.domicilioDireccion ?? null,
        conDomicilio ? lat : null,
        conDomicilio ? lon : null,
        d.provincia,
        d.municipio,
        d.circunscripcion,
        d.choferId,
        d.id,
      ];
      const r = fila
        ? await cliente.query(
            `UPDATE notarios SET
               telefono = COALESCE(telefono, $2),
               correo = COALESCE(correo, $3),
               domicilio_direccion = COALESCE(domicilio_direccion, $4),
               domicilio_lat = CASE WHEN domicilio IS NULL THEN $5::float8 ELSE domicilio_lat END,
               domicilio_lon = CASE WHEN domicilio IS NULL THEN $6::float8 ELSE domicilio_lon END,
               domicilio = COALESCE(domicilio, CASE WHEN $5::float8 IS NULL THEN NULL
                 ELSE ST_SetSRID(ST_MakePoint($6::float8, $5::float8), 4326)::geography END),
               provincia = COALESCE(provincia, $7),
               municipio = COALESCE(municipio, $8),
               circunscripcion = COALESCE(circunscripcion, $9),
               chofer_id = $10::uuid,
               dispositivo_id = $11::uuid,
               estado = CASE WHEN estado = 'registrado' THEN 'app_vinculada' ELSE estado END,
               actualizado_en = now()
             WHERE ci = $1
             RETURNING id`,
            comunes,
          )
        : await cliente.query(
            `INSERT INTO notarios
               (ci, nombres, apellidos, telefono, correo, domicilio_direccion,
                domicilio_lat, domicilio_lon, domicilio, provincia, municipio,
                circunscripcion, chofer_id, dispositivo_id, estado, creado_por)
             VALUES ($1, $12, $13, $2, $3, $4, $5::float8, $6::float8,
                     CASE WHEN $5::float8 IS NULL THEN NULL
                          ELSE ST_SetSRID(ST_MakePoint($6::float8, $5::float8), 4326)::geography END,
                     $7, $8, $9, $10::uuid, $11::uuid, 'app_vinculada', 'app')
             RETURNING id`,
            [...comunes, nombres, apellidos],
          );
      await cliente.query('COMMIT');
      return {
        notarioId: r.rows[0]?.id ?? null,
        vinculado: true,
        mensaje: fila ? 'Notario vinculado al dispositivo' : 'Notario registrado',
      };
    } catch (e: any) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      this.log.warn(`No se pudo vincular el notario CI ${ci}: ${e?.message}`);
      return { notarioId: null, vinculado: false, mensaje: 'No se pudo vincular el notario' };
    } finally {
      cliente.release();
    }
  }

  // ----------------------------------------------------------------- apoyo

  private validarDomicilio(lat?: number | null, lon?: number | null) {
    if ((lat == null) !== (lon == null)) {
      throw new BadRequestException('Debe indicar latitud y longitud del domicilio juntas');
    }
  }

  private async validarRecinto(id: number) {
    const r = await this.db.pool.query(
      `SELECT estado_verificacion FROM recintos WHERE id = $1 AND tipo = 'recinto'`,
      [id],
    );
    if (!r.rowCount) throw new BadRequestException(`El recinto ${id} no existe`);
    if (r.rows[0].estado_verificacion === 'depurado') {
      throw new BadRequestException(`El recinto ${id} fue depurado: elija otro`);
    }
  }

  private async idsRecintos(filas: Record<string, unknown>[]): Promise<Set<number>> {
    const ids = [
      ...new Set(
        filas.map((f) => Number(f.recintoId)).filter((n) => Number.isInteger(n) && n > 0),
      ),
    ];
    if (!ids.length) return new Set();
    const r = await this.db.pool.query(
      `SELECT id FROM recintos WHERE id = ANY($1::bigint[]) AND tipo = 'recinto'
         AND estado_verificacion <> 'depurado'`,
      [ids],
    );
    return new Set(r.rows.map((x) => Number(x.id)));
  }
}
