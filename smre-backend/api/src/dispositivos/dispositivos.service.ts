import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { DispositivoTokenService } from '../auth/dispositivo-token.service';
import { NotariosService } from '../notarios/notarios.service';
import { AccesoDispositivoDto } from './dto/acceso-dispositivo.dto';
import { RegistrarDispositivoDto } from './dto/registrar-dispositivo.dto';

type FilaDispositivo = {
  id: string;
  imei_hash: string;
  imei_ultimos: string;
  fingerprint: string;
  chofer_id: string;
  nombre: string;
  cargo: string;
  carnet: string | null;
  circunscripcion: number;
  municipio: string;
  provincia: string;
  recinto: string | null;
  imei_fuente: string | null;
  creado_en: Date;
  token_version: number;
};

/**
 * Registro único de dispositivos por IMEI.
 *
 * El IMEI nunca se guarda en claro: se almacena su hash SHA-256 con una sal
 * (DEVICE_HASH_PEPPER) y los últimos cuatro dígitos para soporte técnico.
 * Cada IMEI tiene exactamente un registro y una huella de teléfono asociada.
 */
@Injectable()
export class DispositivosService implements OnModuleInit {
  private readonly log = new Logger(DispositivosService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: DispositivoTokenService,
    private readonly notarios: NotariosService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(`
        CREATE TABLE IF NOT EXISTS dispositivos (
          id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          imei_hash       TEXT NOT NULL UNIQUE,
          imei_ultimos    TEXT NOT NULL,
          fingerprint     TEXT NOT NULL,
          chofer_id       UUID NOT NULL UNIQUE,
          nombre          TEXT NOT NULL,
          cargo           TEXT NOT NULL,
          carnet          TEXT,
          circunscripcion INTEGER NOT NULL,
          municipio       TEXT NOT NULL,
          provincia       TEXT NOT NULL,
          recinto         TEXT,
          imei_fuente     TEXT,
          creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
          actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
          ultimo_acceso   TIMESTAMPTZ
        )
      `);
      // Los despliegues existentes no tenían carnet: se agrega sin borrar datos.
      await this.db.pool.query(
        `ALTER TABLE dispositivos ADD COLUMN IF NOT EXISTS carnet TEXT`,
      );
      // Versión del token: incrementarla revoca los tokens ya emitidos.
      await this.db.pool.query(
        `ALTER TABLE dispositivos ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0`,
      );
      await this.db.pool.query(
        `CREATE INDEX IF NOT EXISTS idx_dispositivos_chofer ON dispositivos (chofer_id)`,
      );
      this.log.log('Tabla dispositivos verificada');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar la tabla dispositivos: ${e?.message}`);
    }
  }

  private get sal(): string {
    const valor = process.env.DEVICE_HASH_PEPPER;
    if (!valor && process.env.NODE_ENV === 'production') {
      throw new Error(
        'DEVICE_HASH_PEPPER es obligatorio en producción: no se puede hashear el IMEI con el valor por defecto',
      );
    }
    return valor || 'smre-dispositivo-hash-2026';
  }

  private hashImei(imei: string): string {
    return createHash('sha256')
      .update(`${this.sal}:${imei.trim()}`)
      .digest('hex');
  }

  private ultimos(imei: string): string {
    const limpio = imei.trim();
    return limpio.length <= 4 ? limpio : limpio.slice(-4);
  }

  /**
   * UUID v3 (MD5) equivalente a `UUID.nameUUIDFromBytes` de Java. La app del
   * responsable deriva el choferId del identificador del dispositivo; el
   * servidor lo recalcula para que nadie pueda inventar un choferId ajeno.
   */
  private uuidChofer(identificador: string): string {
    const hash = createHash('md5')
      .update(`smre:chofer:${identificador}`, 'utf8')
      .digest();
    hash[6] = (hash[6] & 0x0f) | 0x30;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    const h = hash.toString('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(
      16,
      20,
    )}-${h.slice(20)}`;
  }

  private resumen(fila: FilaDispositivo) {
    return {
      id: fila.id,
      choferId: fila.chofer_id,
      nombre: fila.nombre,
      cargo: fila.cargo,
      carnet: fila.carnet,
      circunscripcion: fila.circunscripcion,
      municipio: fila.municipio,
      provincia: fila.provincia,
      recinto: fila.recinto,
      imeiUltimos: fila.imei_ultimos,
      creadoEn: fila.creado_en,
    };
  }

  private emitirToken(fila: FilaDispositivo) {
    const { token, expiraEn } = this.tokens.emitir({
      sub: fila.chofer_id,
      preferred_username: `dispositivo-${fila.imei_ultimos}`,
      rol: 'chofer',
      realm_access: { roles: ['chofer'] },
      nombre: fila.nombre,
      cargo: fila.cargo,
      carnet: fila.carnet,
      circunscripcion: fila.circunscripcion,
      municipio: fila.municipio,
      provincia: fila.provincia,
      recinto: fila.recinto,
      imeiUltimos: fila.imei_ultimos,
      ver: Number(fila.token_version ?? 0),
    });
    return { token, expiraEn, dispositivo: this.resumen(fila) };
  }

  private async buscarPorHash(hash: string): Promise<FilaDispositivo | null> {
    const r = await this.db.pool.query(
      'SELECT * FROM dispositivos WHERE imei_hash = $1',
      [hash],
    );
    return (r.rows[0] as FilaDispositivo) ?? null;
  }

  /**
   * Alta idempotente: si el IMEI ya existe y la huella coincide, se renueva el
   * token (reintentos tras un corte de red). Si la huella no coincide, se
   * rechaza: el IMEI está vinculado a otro teléfono.
   */
  async registrar(dto: RegistrarDispositivoDto) {
    // Primero el padrón y el código de activación: sin ellos no se registra
    // el celular ni se emite token (antes bastaba con conocer el CI).
    const choferId = this.uuidChofer(dto.imei.trim());
    if (String(dto.choferId).toLowerCase() !== choferId) {
      throw new BadRequestException(
        'El identificador del chofer no corresponde al dispositivo. Reinstale la app y vuelva a registrarse.',
      );
    }
    await this.notarios.autorizarRegistro({
      ci: dto.carnet,
      choferId,
      codigo: dto.codigoActivacion,
    });
    const resultado = await this.registrarDispositivo(dto);
    const d = resultado.dispositivo;
    // El móvil pertenece a un notario electoral: se crea o vincula por CI.
    const notario = await this.notarios.vincularDesdeDispositivo({
      id: d.id,
      choferId: d.choferId,
      carnet: d.carnet,
      nombre: d.nombre,
      circunscripcion: d.circunscripcion,
      municipio: d.municipio,
      provincia: d.provincia,
      nombres: dto.nombres,
      apellidos: dto.apellidos,
      telefono: dto.telefono,
      correo: dto.correo,
      domicilioDireccion: dto.domicilioDireccion,
      domicilioLat: dto.domicilioLat,
      domicilioLon: dto.domicilioLon,
    });
    if (!notario.vinculado) {
      // Sin notario vinculado el token no serviría (el guard lo rechaza):
      // mejor decirlo ahora con el motivo.
      throw new ConflictException(notario.mensaje);
    }
    return { ...resultado, notario };
  }

  private async registrarDispositivo(dto: RegistrarDispositivoDto) {
    const imei = dto.imei.trim();
    const choferEsperado = this.uuidChofer(imei);
    if (String(dto.choferId).toLowerCase() !== choferEsperado) {
      throw new BadRequestException(
        'El identificador del chofer no corresponde al dispositivo. Reinstale la app y vuelva a registrarse.',
      );
    }
    const hash = this.hashImei(imei);
    const existente = await this.buscarPorHash(hash);

    if (existente) {
      if (existente.chofer_id !== choferEsperado) {
        throw new ForbiddenException(
          'El registro del dispositivo no coincide con su identificador. Comuníquese con el administrador.',
        );
      }
      if (existente.fingerprint !== dto.fingerprint.trim()) {
        throw new ConflictException(
          `El IMEI …${existente.imei_ultimos} ya está registrado en otro dispositivo. ` +
            'Comuníquese con el administrador del SMRE.',
        );
      }
      const r = await this.db.pool.query(
        `UPDATE dispositivos SET
           nombre = $2,
           cargo = $3,
           carnet = $4,
           circunscripcion = $5,
           municipio = $6,
           provincia = $7,
           recinto = COALESCE($8, recinto),
           imei_fuente = COALESCE($9, imei_fuente),
           actualizado_en = now(),
           ultimo_acceso = now()
         WHERE id = $1
         RETURNING *`,
        [
          existente.id,
          dto.nombre.trim(),
          dto.cargo.trim(),
          dto.carnet.trim(),
          dto.circunscripcion,
          dto.municipio.trim(),
          dto.provincia.trim(),
          dto.recinto?.trim() || null,
          dto.imeiFuente?.trim() || null,
        ],
      );
      return this.emitirToken(r.rows[0] as FilaDispositivo);
    }

    try {
      const r = await this.db.pool.query(
        `INSERT INTO dispositivos
           (imei_hash, imei_ultimos, fingerprint, chofer_id, nombre, cargo,
            carnet, circunscripcion, municipio, provincia, recinto, imei_fuente,
            ultimo_acceso)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
         RETURNING *`,
        [
          hash,
          this.ultimos(imei),
          dto.fingerprint.trim(),
          dto.choferId,
          dto.nombre.trim(),
          dto.cargo.trim(),
          dto.carnet.trim(),
          dto.circunscripcion,
          dto.municipio.trim(),
          dto.provincia.trim(),
          dto.recinto?.trim() || null,
          dto.imeiFuente?.trim() || null,
        ],
      );
      this.log.log(
        `Dispositivo registrado: IMEI …${this.ultimos(imei)} · ${dto.municipio}`,
      );
      return this.emitirToken(r.rows[0] as FilaDispositivo);
    } catch (e: any) {
      if (e?.code === '23505') {
        const otra = await this.buscarPorHash(hash);
        if (otra && otra.fingerprint === dto.fingerprint.trim()) {
          return this.emitirToken(otra);
        }
        throw new ConflictException(
          'El IMEI o el identificador del chofer ya están registrados.',
        );
      }
      throw e;
    }
  }

  /** Acceso desde el mismo teléfono ya registrado. */
  async acceder(dto: AccesoDispositivoDto) {
    const hash = this.hashImei(dto.imei);
    const fila = await this.buscarPorHash(hash);
    if (!fila) {
      throw new NotFoundException(
        'El dispositivo no está registrado. Complete el registro del responsable.',
      );
    }
    if (fila.fingerprint !== dto.fingerprint.trim()) {
      throw new ForbiddenException(
        `Este IMEI pertenece a otro teléfono (…${fila.imei_ultimos}). ` +
          'Por seguridad solo puede usarse en el dispositivo original.',
      );
    }
    // Sin notario activo (desvinculado o dado de baja) no se renueva el token:
    // la app muestra el aviso y lleva al registro con código de activación.
    const vinculo = await this.db.pool.query(
      `SELECT 1 FROM notarios WHERE chofer_id = $1 AND estado <> 'baja' LIMIT 1`,
      [fila.chofer_id],
    );
    if (!vinculo.rowCount) {
      throw new ForbiddenException(
        'Este celular ya no está vinculado a un notario activo. ' +
          'Vuelva al registro e ingrese el código de activación que le entregó el TED.',
      );
    }
    const r = await this.db.pool.query(
      'UPDATE dispositivos SET ultimo_acceso = now() WHERE id = $1 RETURNING *',
      [fila.id],
    );
    return this.emitirToken(r.rows[0] as FilaDispositivo);
  }

  /** Listado administrativo (sin exponer el IMEI completo). */
  async listar() {
    const r = await this.db.pool.query(
      `SELECT id, imei_ultimos, chofer_id, nombre, cargo, carnet, circunscripcion,
              municipio, provincia, recinto, creado_en, ultimo_acceso
       FROM dispositivos
       ORDER BY creado_en DESC
       LIMIT 500`,
    );
    return r.rows;
  }
}
