import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { DispositivoTokenService } from '../auth/dispositivo-token.service';
import { MaletasService } from '../maletas/maletas.service';
import { CrearOperadorCdlDto } from './dto/crear-operador-cdl.dto';
import { RegistrarDispositivoCdlDto } from './dto/registrar-dispositivo-cdl.dto';
import { AccesoCdlDto } from './dto/acceso-cdl.dto';
import { EscanearCdlDto } from './dto/escanear-cdl.dto';

type OperadorFila = {
  id: string;
  nombre: string;
  carnet: string;
  linea: number;
  circunscripcion: number;
  cdl_id: number;
  codigo_hash: string;
  dispositivo_hash: string | null;
  fingerprint: string | null;
  modelo: string | null;
  activo: boolean;
  token_version: number;
  creado_en: Date;
  ultimo_acceso: Date | null;
};

/**
 * Operadores de CDL: registro de maletas (armado) y despacho (salida + en
 * camino).Rol separado del responsable de maleta; cada celular de línea queda
 * ligado de forma única a un operador y a una línea de producción.
 */
@Injectable()
export class CdlService implements OnModuleInit {
  private readonly log = new Logger(CdlService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: DispositivoTokenService,
    private readonly maletas: MaletasService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(`
        CREATE TABLE IF NOT EXISTS cdl_operadores (
          id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          nombre          TEXT NOT NULL,
          carnet          TEXT NOT NULL,
          linea           INTEGER NOT NULL,
          circunscripcion INTEGER NOT NULL,
          cdl_id          INTEGER NOT NULL,
          codigo_hash     TEXT NOT NULL UNIQUE,
          dispositivo_hash TEXT UNIQUE,
          fingerprint     TEXT,
          modelo          TEXT,
          activo          BOOLEAN NOT NULL DEFAULT TRUE,
          token_version   INTEGER NOT NULL DEFAULT 0,
          creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
          ultimo_acceso   TIMESTAMPTZ
        )
      `);
      // Despliegues previos: la versión del token permite revocar credenciales
      // de operadores CDL sin esperar a que caduquen.
      await this.db.pool.query(
        `ALTER TABLE cdl_operadores ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0`,
      );
      await this.db.pool.query(`
        CREATE TABLE IF NOT EXISTS cdl_escaneos (
          id              BIGSERIAL PRIMARY KEY,
          operador_id     UUID NOT NULL,
          operador_nombre TEXT NOT NULL,
          linea           INTEGER NOT NULL,
          circunscripcion INTEGER NOT NULL,
          cdl_id          INTEGER,
          cdl_codigo      TEXT,
          codigo          TEXT NOT NULL,
          modo            TEXT NOT NULL,
          tipo            TEXT NOT NULL,
          estado_anterior TEXT,
          estado_nuevo    TEXT,
          exitoso         BOOLEAN NOT NULL,
          mensaje         TEXT NOT NULL,
          distancia_m     DOUBLE PRECISION,
          latitud         DOUBLE PRECISION,
          longitud        DOUBLE PRECISION,
          creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await this.db.pool.query(
        `CREATE INDEX IF NOT EXISTS idx_cdl_escaneos_linea ON cdl_escaneos (linea, creado_en DESC)`,
      );
      await this.db.pool.query(
        `CREATE INDEX IF NOT EXISTS idx_cdl_escaneos_codigo ON cdl_escaneos (codigo)`,
      );
      await this.db.pool.query(
        `CREATE INDEX IF NOT EXISTS idx_cdl_escaneos_operador ON cdl_escaneos (operador_id, creado_en DESC)`,
      );
      this.log.log('Tablas de operadores CDL verificadas');
    } catch (e: any) {
      this.log.warn(`No se pudieron preparar las tablas CDL: ${e?.message}`);
    }
  }

  private get sal(): string {
    const valor = process.env.DEVICE_HASH_PEPPER;
    if (!valor && process.env.NODE_ENV === 'production') {
      throw new Error(
        'DEVICE_HASH_PEPPER es obligatorio en producción: no se puede hashear la credencial CDL con el valor por defecto',
      );
    }
    return valor || 'smre-dispositivo-hash-2026';
  }

  private hash(valor: string): string {
    return createHash('sha256')
      .update(`${this.sal}:${valor.trim().toUpperCase()}`)
      .digest('hex');
  }

  private resumenOperador(fila: OperadorFila) {
    return {
      id: fila.id,
      nombre: fila.nombre,
      carnet: fila.carnet,
      linea: fila.linea,
      circunscripcion: fila.circunscripcion,
      cdlId: fila.cdl_id,
      creadoEn: fila.creado_en,
      ultimoAcceso: fila.ultimo_acceso,
    };
  }

  private actor(fila: OperadorFila): string {
    return `cdl:${fila.id}:L${fila.linea}:${fila.nombre}`;
  }

  private emitir(fila: OperadorFila) {
    const { token, expiraEn } = this.tokens.emitir({
      sub: fila.id,
      preferred_username: `cdl-L${fila.linea}-${fila.nombre.slice(0, 12)}`,
      rol: 'cdl',
      realm_access: { roles: ['cdl'] },
      nombre: fila.nombre,
      carnet: fila.carnet,
      linea: fila.linea,
      circunscripcion: fila.circunscripcion,
      cdlId: fila.cdl_id,
      tipoDispositivo: 'cdl',
      ver: Number(fila.token_version ?? 0),
    });
    return { token, expiraEn, operador: this.resumenOperador(fila) };
  }

  private async porId(id: string): Promise<OperadorFila | null> {
    const r = await this.db.pool.query(
      'SELECT * FROM cdl_operadores WHERE id = $1',
      [id],
    );
    return (r.rows[0] as OperadorFila) ?? null;
  }

  /** Alta de operador: devuelve la credencial una sola vez. */
  async crearOperador(dto: CrearOperadorCdlDto, actor: string) {
    const cdl = await this.db.pool.query(
      `SELECT id, codigo, nombre FROM recintos
        WHERE id = $1 AND tipo = 'cdl' AND activo`,
      [dto.cdlId],
    );
    if ((cdl.rowCount ?? 0) === 0) {
      throw new NotFoundException('No existe un CDL activo con ese identificador');
    }

    const codigoAcceso = `CDL-${randomBytes(5).toString('hex').toUpperCase()}`;
    const r = await this.db.pool.query(
      `INSERT INTO cdl_operadores
         (nombre, carnet, linea, circunscripcion, cdl_id, codigo_hash)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        dto.nombre.trim(),
        dto.carnet.trim().toUpperCase(),
        dto.linea,
        dto.circunscripcion,
        dto.cdlId,
        this.hash(codigoAcceso),
      ],
    );
    this.log.log(`Operador CDL ${dto.nombre} creado por ${actor} (línea ${dto.linea})`);
    return {
      ...this.resumenOperador(r.rows[0] as OperadorFila),
      cdl: cdl.rows[0],
      codigoAcceso,
    };
  }

  /** Genera una nueva credencial (la anterior deja de servir). Solo admin. */
  async regenerarCredencial(id: string) {
    const fila = await this.porId(id);
    if (!fila) {
      throw new NotFoundException('Operador no encontrado');
    }
    const codigoAcceso = `CDL-${randomBytes(5).toString('hex').toUpperCase()}`;
    await this.db.pool.query(
      'UPDATE cdl_operadores SET codigo_hash = $2 WHERE id = $1',
      [id, this.hash(codigoAcceso)],
    );
    this.log.log(`Credencial regenerada para el operador ${fila.nombre}`);
    return { ...this.resumenOperador(fila), codigoAcceso };
  }

  async listarOperadores() {
    const r = await this.db.pool.query(`
      SELECT o.id, o.nombre, o.carnet, o.linea, o.circunscripcion,
             o.cdl_id, o.activo, o.creado_en, o.ultimo_acceso,
             r.codigo AS cdl_codigo, r.nombre AS cdl_nombre
      FROM cdl_operadores o
      LEFT JOIN recintos r ON r.id = o.cdl_id
      ORDER BY o.linea, o.nombre
    `);
    return r.rows;
  }

  async desactivarOperador(id: string) {
    const r = await this.db.pool.query(
      `UPDATE cdl_operadores SET activo = FALSE WHERE id = $1 RETURNING id`,
      [id],
    );
    if ((r.rowCount ?? 0) === 0) {
      throw new NotFoundException('Operador no encontrado');
    }
    return { id, activo: false };
  }

  /** Primer ingreso del celular: credencial + huella única del dispositivo. */
  async registrarDispositivo(dto: RegistrarDispositivoCdlDto) {
    const hashCodigo = this.hash(dto.codigoAcceso);
    const r = await this.db.pool.query(
      `SELECT * FROM cdl_operadores WHERE codigo_hash = $1 AND activo`,
      [hashCodigo],
    );
    const fila = r.rows[0] as OperadorFila | undefined;
    if (!fila) {
      throw new UnauthorizedException('Credencial de operador CDL inválida');
    }

    const hashDispositivo = this.hash(dto.dispositivoId);
    if (fila.dispositivo_hash && fila.dispositivo_hash !== hashDispositivo) {
      throw new ForbiddenException(
        'Esta credencial ya está vinculada a otro teléfono. Comuníquese con el administrador.',
      );
    }
    if (fila.fingerprint && fila.fingerprint !== dto.fingerprint) {
      throw new ForbiddenException(
        'El teléfono no coincide con el registrado para este operador.',
      );
    }

    await this.db.pool.query(
      `UPDATE cdl_operadores
         SET dispositivo_hash = $2, fingerprint = $3, modelo = $4,
             ultimo_acceso = now()
       WHERE id = $1`,
      [fila.id, hashDispositivo, dto.fingerprint, dto.modelo?.trim() || null],
    );
    return this.emitir({ ...fila, dispositivo_hash: hashDispositivo });
  }

  /** Renovación de token sin volver a escribir la credencial. */
  async acceso(dto: AccesoCdlDto) {
    const r = await this.db.pool.query(
      `SELECT * FROM cdl_operadores
        WHERE dispositivo_hash = $1 AND fingerprint = $2 AND activo`,
      [this.hash(dto.dispositivoId), dto.fingerprint],
    );
    const fila = r.rows[0] as OperadorFila | undefined;
    if (!fila) {
      throw new UnauthorizedException('Dispositivo CDL no autorizado');
    }
    await this.db.pool.query(
      'UPDATE cdl_operadores SET ultimo_acceso = now() WHERE id = $1',
      [fila.id],
    );
    return this.emitir(fila);
  }

  private async registrarEscaneo(
    operador: OperadorFila,
    datos: {
      codigo: string;
      modo: string;
      tipo: string;
      exitoso: boolean;
      mensaje: string;
      distancia?: number | null;
      latitud: number;
      longitud: number;
      estadoAnterior?: string | null;
      estadoNuevo?: string | null;
    },
  ) {
    const cdl = await this.db.pool.query(
      'SELECT codigo FROM recintos WHERE id = $1',
      [operador.cdl_id],
    );
    await this.db.pool.query(
      `INSERT INTO cdl_escaneos
         (operador_id, operador_nombre, linea, circunscripcion, cdl_id,
          cdl_codigo, codigo, modo, tipo, estado_anterior, estado_nuevo,
          exitoso, mensaje, distancia_m, latitud, longitud)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        operador.id,
        operador.nombre,
        operador.linea,
        operador.circunscripcion,
        operador.cdl_id,
        cdl.rows[0]?.codigo ?? null,
        datos.codigo,
        datos.modo,
        datos.tipo,
        datos.estadoAnterior ?? null,
        datos.estadoNuevo ?? null,
        datos.exitoso,
        datos.mensaje.slice(0, 500),
        Number.isFinite(datos.distancia) ? datos.distancia : null,
        datos.latitud,
        datos.longitud,
      ],
    );
  }

  /**
   * Escaneo de una línea. Separa estrictamente las dos fases: en `registro`
   * solo se pueden dar de alta maletas nuevas; en `despacho` solo salida del
   * CDL y puesta en camino. Los eventos de recinto quedan para el responsable.
   */
  async escanear(operadorId: string, dto: EscanearCdlDto) {
    const operador = await this.porId(operadorId);
    if (!operador || !operador.activo) {
      throw new UnauthorizedException('Operador CDL inactivo');
    }
    if (!Number.isFinite(dto.latitud) || !Number.isFinite(dto.longitud)) {
      throw new BadRequestException('La ubicación GPS es obligatoria');
    }

    const comun = {
      codigo: '',
      modo: dto.modo,
      latitud: dto.latitud,
      longitud: dto.longitud,
    };

    try {
      const validacion = await this.maletas.validar({
        payload: dto.payload,
        latitud: dto.latitud,
        longitud: dto.longitud,
        cdlId: operador.cdl_id,
      });
      const codigo: string =
        validacion?.codigo ?? String(dto.payload.split('|')[1] ?? '').trim();
      comun.codigo = codigo;

      let resultado: any = validacion;
      let tipo = 'consulta';
      let distancia = validacion?.distanciaMetros;

      if (!validacion.existe) {
        if (dto.modo !== 'registro') {
          throw new ConflictException(
            'La maleta aún no está registrada. Escanéela primero en la fase de armado.',
          );
        }
        resultado = await this.maletas.registrarEnCdl(
          {
            payload: dto.payload,
            cdlId: operador.cdl_id,
            latitud: dto.latitud,
            longitud: dto.longitud,
            descripcion: dto.descripcion,
          },
          this.actor(operador),
        );
        tipo = 'registro';
      } else if (dto.modo === 'registro') {
        tipo = 'duplicado';
        await this.registrarEscaneo(operador, {
          ...comun,
          tipo,
          exitoso: false,
          mensaje: `La maleta ${codigo} ya estaba registrada (${validacion.estadoEtiqueta ?? validacion.estado}).`,
          distancia,
          estadoNuevo: validacion.estado,
        });
        return {
          ...validacion,
          tipoEscaneo: tipo,
          modo: dto.modo,
          operador: this.resumenOperador(operador),
          mensaje: `Ya registrada: ${codigo} · ${validacion.estadoEtiqueta ?? validacion.estado}`,
        };
      } else {
        const siguiente = validacion.siguienteEvento;
        if (siguiente === 'en_camino') {
          throw new ConflictException(
            `La maleta ${codigo} ya salió del CDL. La sube al bus un notario del vehículo, escaneándola desde su app.`,
          );
        }
        if (siguiente !== 'salida_cdl') {
          throw new ConflictException(
            `La maleta ${codigo} ya está ${validacion.estadoEtiqueta ?? validacion.estado}: no corresponde al despacho del CDL.`,
          );
        }
        // El operador solo marca la salida del CDL. En qué vehículo va lo
        // registra el notario al subirla al bus; el recinto, al bajarla.
        resultado = await this.maletas.registrarEvento(
          codigo,
          {
            tipo: siguiente,
            latitud: dto.latitud,
            longitud: dto.longitud,
            cdlId: operador.cdl_id,
            recintoCodigo: dto.recintoCodigo,
            transporte: dto.transporte,
          },
          this.actor(operador),
        );
        tipo = siguiente;
        distancia = resultado?.geocerca?.distanciaMetros ?? distancia;
      }

      await this.registrarEscaneo(operador, {
        ...comun,
        tipo,
        exitoso: true,
        mensaje: resultado?.mensaje ?? validacion?.mensaje ?? 'Escaneo registrado',
        distancia,
        estadoAnterior: validacion.estado,
        estadoNuevo: resultado?.estado ?? validacion.estado,
      });

      return {
        ...resultado,
        tipoEscaneo: tipo,
        modo: dto.modo,
        codigo,
        operador: this.resumenOperador(operador),
        mensaje: resultado?.mensaje ?? validacion?.mensaje ?? 'Escaneo registrado',
      };
    } catch (e: any) {
      await this.registrarEscaneo(operador, {
        ...comun,
        tipo: 'error',
        exitoso: false,
        mensaje: e?.message ?? 'Error al procesar el escaneo',
        latitud: dto.latitud,
        longitud: dto.longitud,
      }).catch(() => undefined);
      throw e;
    }
  }

  async listarEscaneos(filtros: {
    linea?: string;
    circunscripcion?: string;
    estado?: string;
    q?: string;
    limit?: string;
  }) {
    const where: string[] = [];
    const params: any[] = [];
    if (filtros.linea) {
      params.push(Number(filtros.linea));
      where.push(`linea = $${params.length}`);
    }
    if (filtros.circunscripcion) {
      params.push(Number(filtros.circunscripcion));
      where.push(`circunscripcion = $${params.length}`);
    }
    if (filtros.estado) {
      params.push(`%${filtros.estado}%`);
      where.push(`(estado_nuevo ILIKE $${params.length} OR tipo ILIKE $${params.length})`);
    }
    if (filtros.q?.trim()) {
      params.push(`%${filtros.q.trim()}%`);
      where.push(
        `(codigo ILIKE $${params.length} OR operador_nombre ILIKE $${params.length})`,
      );
    }
    const limit = Math.min(Math.max(Number(filtros.limit) || 100, 1), 1000);
    params.push(limit);
    const r = await this.db.pool.query(
      `SELECT * FROM cdl_escaneos
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY creado_en DESC LIMIT $${params.length}`,
      params,
    );
    return r.rows;
  }

  /** Resumen por línea de despacho (últimas 24 h). */
  async resumen() {
    const r = await this.db.pool.query(`
      SELECT linea,
             count(*)::int AS total,
             count(*) FILTER (WHERE exitoso)::int AS exitosos,
             count(*) FILTER (WHERE exitoso AND tipo = 'registro')::int AS registros,
             count(*) FILTER (WHERE exitoso AND tipo = 'salida_cdl')::int AS salidas,
             count(*) FILTER (WHERE exitoso AND tipo = 'en_camino')::int AS en_camino,
             count(*) FILTER (WHERE NOT exitoso)::int AS errores,
             max(creado_en) AS ultimo
      FROM cdl_escaneos
      WHERE creado_en >= now() - interval '24 hours'
      GROUP BY linea ORDER BY linea
    `);
    const total = await this.db.pool.query(`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE exitoso)::int AS exitosos,
             count(*) FILTER (WHERE NOT exitoso)::int AS errores
      FROM cdl_escaneos WHERE creado_en >= now() - interval '24 hours'
    `);
    return { lineas: r.rows, total: total.rows[0] };
  }
}
