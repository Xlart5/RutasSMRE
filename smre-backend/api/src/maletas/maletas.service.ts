import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PoolClient } from 'pg';
import * as QRCode from 'qrcode';
import { DatabaseService } from '../database/database.service';
import { GpsGateway } from '../gps/gps.gateway';
import { StorageService } from '../storage/storage.service';
import { CrearMaletaDto } from './dto/crear-maleta.dto';
import { CrearRecintoDto } from './dto/crear-recinto.dto';
import { EventoMaletaDto } from './dto/evento-maleta.dto';
import { RegistrarMaletaDto } from './dto/registrar-maleta.dto';
import { ValidarQrDto } from './dto/validar-qr.dto';

/**
 * Hora con la que queda un evento en la bitácora. `valor` null = hora del
 * servidor (escaneo en línea o sin hora creíble del celular).
 */
export type HoraEvento = {
  valor: Date | null;
  origen: 'servidor' | 'celular' | 'celular_corregida';
  desfaseSegundos?: number;
  capturadoEn?: string;
  motivo?: string;
};

/** Radio de la geocerca: solo se avanza el estado dentro de este radio. */
export const RADIO_GEOCERCA_M = 300;

export const ESTADOS_MALETA = [
  'registrada',
  'en_custodia',
  'en_camino',
  'en_recinto',
  'en_retorno',
  'en_cdl',
] as const;

export const ETIQUETA_ESTADO: Record<string, string> = {
  registrada: 'Registrada en el CDL',
  en_custodia: 'En custodia (salió del CDL)',
  en_camino: 'En camino / en bus',
  en_recinto: 'En recinto electoral',
  en_retorno: 'En retorno al CDL',
  en_cdl: 'En CDL (cadena completa)',
};

type LugarTipo = 'cdl' | 'recinto';

type Transicion = {
  desde: string[];
  hacia: string;
  etiqueta: string;
  lugar: LugarTipo;
};

/**
 * Cadena de estados:
 *   registrada → en_custodia → en_camino → en_recinto
 *              → en_retorno → en_cdl
 *
 * El operador del CDL registra la maleta y marca su salida (en_custodia).
 * Un notario del vehículo la escanea al subirla al bus (en_camino: queda en
 * ese vehículo, sin dueño). Al bajarla en el recinto, el notario que la
 * escanea queda a cargo y la maleta, asignada a su recinto. Después se
 * escanea al salir del recinto y al volver al CDL.
 */
const TRANSICIONES: Record<string, Transicion> = {
  salida_cdl: {
    desde: ['registrada'],
    hacia: 'en_custodia',
    etiqueta: 'salida del CDL',
    lugar: 'cdl',
  },
  en_camino: {
    desde: ['registrada', 'en_custodia'],
    hacia: 'en_camino',
    etiqueta: 'salida hacia el recinto (en camino / en bus)',
    lugar: 'cdl',
  },
  llegada_recinto: {
    desde: ['en_camino'],
    hacia: 'en_recinto',
    etiqueta: 'llegada al recinto electoral',
    lugar: 'recinto',
  },
  salida_recinto: {
    desde: ['en_recinto'],
    hacia: 'en_retorno',
    etiqueta: 'salida del recinto (retorno al CDL)',
    lugar: 'recinto',
  },
  llegada_cdl: {
    desde: ['en_retorno'],
    hacia: 'en_cdl',
    etiqueta: 'llegada al CDL',
    lugar: 'cdl',
  },
};

/** Evento que corresponde al estado actual. */
const SIGUIENTE: Record<string, string | null> = {
  registrada: 'salida_cdl',
  en_custodia: 'en_camino',
  en_camino: 'llegada_recinto',
  en_recinto: 'salida_recinto',
  en_retorno: 'llegada_cdl',
  en_cdl: null,
};

const MIMES_PERMITIDOS = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

/**
 * Comprueba la firma real del archivo, no solo el Content-Type que declara el
 * cliente. Evita subir HTML/ejecutables disfrazados de imagen o PDF.
 */
export function firmaValida(buffer: Buffer, mimetype: string): boolean {
  if (!buffer || buffer.length < 12) return false;
  switch (mimetype) {
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp':
      return (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'application/pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    default:
      return false;
  }
}

type RecintoFila = {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string | null;
  latitud: number | null;
  longitud: number | null;
  tipo: string;
  circunscripcion: number | null;
  municipio: string | null;
  provincia: string | null;
  activo: boolean;
};

function distanciaMetros(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function normalizarLugar(fila: any): RecintoFila {
  return {
    ...fila,
    id: Number(fila.id),
    latitud: fila.latitud === null ? null : Number(fila.latitud),
    longitud: fila.longitud === null ? null : Number(fila.longitud),
    circunscripcion:
      fila.circunscripcion === null ? null : Number(fila.circunscripcion),
  };
}

/**
 * Trazabilidad de maletas electorales:
 *  - QR firmado con HMAC-SHA256 (anti-falsificación).
 *  - Cadena de estados con geocerca obligatoria de 300 m.
 *  - Catálogo de recintos y CDL con coordenadas.
 *  - Actas de entrega/recojo almacenadas en el volumen local.
 */
@Injectable()
export class MaletasService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly gateway: GpsGateway,
  ) {}

  // ---------- Firma del QR ----------

  private secreto(): string {
    const s = process.env.QR_SECRET;
    if (!s && process.env.NODE_ENV === 'production') {
      // Con el valor por defecto cualquiera podría firmar maletas falsas.
      throw new Error('QR_SECRET es obligatorio en producción');
    }
    return s || 'smre-qr-2026-cambiar-en-produccion';
  }

  private firmar(codigo: string): string {
    return createHmac('sha256', this.secreto())
      .update(codigo)
      .digest('hex')
      .slice(0, 24);
  }

  /** Contenido firmado que se codifica dentro del QR. */
  payloadQr(codigo: string): string {
    return `SMRE1|${codigo}|${this.firmar(codigo)}`;
  }

  /**
   * Código de la maleta a partir del QR. El ingreso manual (el código impreso,
   * sin firma) solo sirve para buscar maletas que ya existen: para darlas de
   * alta se exige el QR firmado, si no cualquiera inventaría maletas.
   */
  private codigoDesdePayload(payload: string, permitirManual = true): string | null {
    const texto = String(payload || '').trim();
    if (!texto) return null;
    const partes = texto.split('|');
    if (partes.length !== 3 || partes[0] !== 'SMRE1') {
      if (!permitirManual) return null;
      return /^[A-Z0-9-]{6,40}$/.test(texto) ? texto.toUpperCase() : null;
    }
    const codigo = partes[1];
    const firma = partes[2];
    const esperada = this.firmar(codigo);
    if (firma.length !== esperada.length) return null;
    try {
      const ok = timingSafeEqual(Buffer.from(firma), Buffer.from(esperada));
      return ok ? codigo : null;
    } catch {
      return null;
    }
  }

  private generarCodigo(): string {
    const anio = new Date().getFullYear();
    return `SMRE-MAL-${anio}-${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  private siguienteEvento(estado: string): string | null {
    return SIGUIENTE[estado] ?? null;
  }

  // ---------- Catálogo de lugares ----------

  private async lugarPorId(id: number): Promise<RecintoFila> {
    const r = await this.db.pool.query(
      `SELECT id, codigo, nombre, direccion, latitud, longitud, tipo,
              circunscripcion, municipio, provincia, activo
       FROM recintos WHERE id = $1`,
      [id],
    );
    if (r.rowCount === 0) {
      throw new NotFoundException(`El lugar ${id} no existe`);
    }
    return normalizarLugar(r.rows[0]);
  }

  /**
   * Enlaza la maleta con la primera mesa libre de su recinto y le pasa el
   * notario asignado a esa mesa (fase 3). Si no hay mesas cargadas, no hace
   * nada: la maleta se enlazará al generar las mesas.
   */
  private async vincularMesa(cliente: PoolClient, maletaId: string, recintoId: number): Promise<void> {
    await cliente.query(
      `WITH libre AS (
         SELECT id FROM mesas WHERE recinto_id = $2 AND maleta_id IS NULL
         ORDER BY numero LIMIT 1 FOR UPDATE SKIP LOCKED
       ), m AS (
         UPDATE mesas SET maleta_id = $1 FROM libre WHERE mesas.id = libre.id
         RETURNING mesas.id, mesas.notario_id
       )
       UPDATE maletas SET mesa_id = m.id, notario_id = COALESCE(m.notario_id, maletas.notario_id),
         -- Si las rutas ya están confirmadas, la maleta va en el vehículo de su notario.
         ruta_id = COALESCE((SELECT n.ruta_id FROM notarios n WHERE n.id = m.notario_id), maletas.ruta_id)
       FROM m WHERE maletas.id = $1 AND maletas.mesa_id IS NULL`,
      [maletaId, recintoId],
    );
  }

  /** Un recinto depurado no recibe maletas (regla de la fase 2). */
  private async exigirNoDepurado(recinto: number | string): Promise<void> {
    const r = await this.db.pool.query(
      typeof recinto === 'number'
        ? `SELECT codigo FROM recintos WHERE id = $1 AND estado_verificacion = 'depurado'`
        : `SELECT codigo FROM recintos
           WHERE upper(codigo) = upper($1) AND estado_verificacion = 'depurado'`,
      [recinto],
    );
    if (r.rows[0]) {
      throw new ConflictException(
        `El recinto ${r.rows[0].codigo} fue depurado y no puede recibir maletas`,
      );
    }
  }

  private async recintoPorCodigo(codigo: string): Promise<RecintoFila> {
    const r = await this.db.pool.query(
      `SELECT id, codigo, nombre, direccion, latitud, longitud, tipo,
              circunscripcion, municipio, provincia, activo
       FROM recintos WHERE upper(codigo) = upper($1)`,
      [codigo.trim()],
    );
    if (r.rowCount === 0) {
      throw new NotFoundException(`El recinto ${codigo} no existe`);
    }
    return normalizarLugar(r.rows[0]);
  }

  /** CDL más cercano a una coordenada (para no obligar a elegirlo a mano). */
  private async cdlMasCercano(
    lat: number,
    lon: number,
  ): Promise<RecintoFila | null> {
    const r = await this.db.pool.query(
      `SELECT id, codigo, nombre, direccion, latitud, longitud, tipo,
              circunscripcion, municipio, provincia, activo
       FROM recintos
       WHERE tipo = 'cdl' AND activo
         AND latitud IS NOT NULL AND longitud IS NOT NULL`,
    );
    if (r.rowCount === 0) return null;
    let mejor: { lugar: RecintoFila; distancia: number } | null = null;
    for (const fila of r.rows) {
      const lugar = normalizarLugar(fila);
      const d = distanciaMetros(lat, lon, lugar.latitud!, lugar.longitud!);
      if (!mejor || d < mejor.distancia) mejor = { lugar, distancia: d };
    }
    return mejor?.lugar ?? null;
  }

  private async resolverCdl(
    cdlId: number | undefined,
    lat: number | undefined,
    lon: number | undefined,
  ): Promise<RecintoFila> {
    if (cdlId !== undefined) {
      const lugar = await this.lugarPorId(Number(cdlId));
      if (lugar.tipo !== 'cdl') {
        throw new BadRequestException(
          `El lugar ${lugar.codigo} no es un CDL`,
        );
      }
      return lugar;
    }
    if (lat !== undefined && lon !== undefined) {
      const cercano = await this.cdlMasCercano(Number(lat), Number(lon));
      if (cercano) return cercano;
    }
    throw new BadRequestException(
      'Seleccione el CDL o envíe la ubicación GPS para determinar el más cercano',
    );
  }

  async listarCdls(): Promise<RecintoFila[]> {
    const r = await this.db.pool.query(
      `SELECT id, codigo, nombre, direccion, latitud, longitud, tipo,
              circunscripcion, municipio, provincia, activo
       FROM recintos
       WHERE tipo = 'cdl' AND activo
       ORDER BY nombre ASC`,
    );
    return r.rows.map(normalizarLugar);
  }

  async listarRecintos(filtros: {
    q?: string;
    circunscripcion?: number;
    limit?: number;
  }): Promise<any[]> {
    const where: string[] = [`tipo = 'recinto'`, 'activo'];
    const params: any[] = [];

    if (filtros.circunscripcion !== undefined && !Number.isNaN(Number(filtros.circunscripcion))) {
      params.push(Number(filtros.circunscripcion));
      where.push(`circunscripcion = $${params.length}`);
    }
    if (filtros.q?.trim()) {
      params.push(`%${filtros.q.trim()}%`);
      where.push(
        `(nombre ILIKE $${params.length} OR codigo ILIKE $${params.length}
          OR municipio ILIKE $${params.length})`,
      );
    }

    const limit = Math.min(Math.max(Number(filtros.limit) || 100, 1), 1000);
    params.push(limit);

    const r = await this.db.pool.query(
      `SELECT id, codigo, nombre, direccion, latitud, longitud, tipo,
              circunscripcion, municipio, provincia, activo
       FROM recintos
       WHERE ${where.join(' AND ')}
       ORDER BY nombre ASC
       LIMIT $${params.length}`,
      params,
    );
    return r.rows.map(normalizarLugar);
  }

  /** Alta o actualización de un recinto/CDL. */
  async crearRecinto(dto: CrearRecintoDto, _actor: string): Promise<any> {
    const codigo = (
      dto.codigo?.trim() ||
      `REC-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`
    ).toUpperCase();
    const tipo = dto.tipo === 'cdl' ? 'cdl' : 'recinto';

    const r = await this.db.pool.query(
      `INSERT INTO recintos
         (codigo, nombre, direccion, latitud, longitud, posicion, tipo,
          circunscripcion, municipio, provincia, activo, actualizado_en)
       VALUES ($1, $2, $3, $4::double precision, $5::double precision,
               ST_SetSRID(ST_MakePoint($5::double precision, $4::double precision), 4326)::geography,
               $6, $7, $8, $9, $10, now())
       ON CONFLICT (codigo) DO UPDATE SET
         nombre = EXCLUDED.nombre,
         direccion = COALESCE(EXCLUDED.direccion, recintos.direccion),
         latitud = EXCLUDED.latitud,
         longitud = EXCLUDED.longitud,
         posicion = EXCLUDED.posicion,
         tipo = EXCLUDED.tipo,
         circunscripcion = COALESCE(EXCLUDED.circunscripcion, recintos.circunscripcion),
         municipio = COALESCE(EXCLUDED.municipio, recintos.municipio),
         provincia = COALESCE(EXCLUDED.provincia, recintos.provincia),
         activo = EXCLUDED.activo,
         actualizado_en = now()
       RETURNING id, codigo, nombre, direccion, latitud, longitud, tipo,
                 circunscripcion, municipio, provincia, activo`,
      [
        codigo,
        dto.nombre.trim(),
        dto.direccion?.trim() || null,
        dto.latitud,
        dto.longitud,
        tipo,
        dto.circunscripcion ?? null,
        dto.municipio?.trim() || null,
        dto.provincia?.trim() || null,
        dto.activo ?? true,
      ],
    );
    return normalizarLugar(r.rows[0]);
  }

  // ---------- Geocerca ----------

  /**
   * Evalúa la distancia a un lugar sin lanzar excepción (para el escaneo
   * previo, donde la app necesita mostrar "está a X m").
   */
  private evaluarGeocerca(
    lugar: RecintoFila | null,
    lat?: number,
    lon?: number,
  ): {
    distanciaMetros: number | null;
    dentroDelRadio: boolean;
    sinUbicacion: boolean;
    radioMetros: number;
  } {
    if (!lugar || lugar.latitud === null || lugar.longitud === null) {
      return {
        distanciaMetros: null,
        dentroDelRadio: false,
        sinUbicacion: true,
        radioMetros: RADIO_GEOCERCA_M,
      };
    }
    if (lat === undefined || lon === undefined) {
      return {
        distanciaMetros: null,
        dentroDelRadio: false,
        sinUbicacion: true,
        radioMetros: RADIO_GEOCERCA_M,
      };
    }
    const distancia = Math.round(
      distanciaMetros(
        Number(lat),
        Number(lon),
        lugar.latitud,
        lugar.longitud,
      ),
    );
    return {
      distanciaMetros: distancia,
      dentroDelRadio: distancia <= RADIO_GEOCERCA_M,
      sinUbicacion: false,
      radioMetros: RADIO_GEOCERCA_M,
    };
  }

  /** Geocerca obligatoria: rechaza el evento si el teléfono está fuera. */
  private exigirGeocerca(
    lugar: RecintoFila,
    lat?: number,
    lon?: number,
  ): { distanciaMetros: number; dentroDelRadio: true } {
    if (lat === undefined || lon === undefined) {
      throw new BadRequestException(
        'La geocerca exige la ubicación GPS del dispositivo. Active el GPS e intente nuevamente.',
      );
    }
    if (lugar.latitud === null || lugar.longitud === null) {
      throw new BadRequestException(
        `El lugar ${lugar.nombre} no tiene coordenadas registradas; no se puede validar la geocerca`,
      );
    }
    const distancia = Math.round(
      distanciaMetros(Number(lat), Number(lon), lugar.latitud, lugar.longitud),
    );
    if (distancia > RADIO_GEOCERCA_M) {
      throw new ForbiddenException(
        `Fuera de la geocerca: el dispositivo está a ${distancia} m de ${lugar.nombre}. ` +
          `Debe estar a ${RADIO_GEOCERCA_M} m o menos para cambiar el estado.`,
      );
    }
    return { distanciaMetros: distancia, dentroDelRadio: true };
  }

  // ---------- Operaciones ----------

  async crear(dto: CrearMaletaDto, actor: string): Promise<any> {
    const codigo = (dto.codigoQr?.trim() || this.generarCodigo()).toUpperCase();

    let recintoId: number | null = null;
    if (dto.recinto) {
      // Antes del upsert: no se debe tocar un recinto depurado.
      await this.exigirNoDepurado(dto.recinto.codigo.trim());
      const r = await this.db.pool.query(
        `INSERT INTO recintos (codigo, nombre, direccion, latitud, longitud, posicion, tipo)
         VALUES ($1::text, $2::text, $3::text,
                 $4::double precision, $5::double precision,
                 CASE WHEN $4::double precision IS NOT NULL
                           AND $5::double precision IS NOT NULL
                      THEN ST_SetSRID(
                             ST_MakePoint($5::double precision, $4::double precision),
                             4326
                           )::geography
                      ELSE NULL END,
                 'recinto')
         ON CONFLICT (codigo) DO UPDATE SET
           nombre    = EXCLUDED.nombre,
           direccion = COALESCE(EXCLUDED.direccion, recintos.direccion),
           latitud   = COALESCE(EXCLUDED.latitud, recintos.latitud),
           longitud  = COALESCE(EXCLUDED.longitud, recintos.longitud),
           posicion  = COALESCE(EXCLUDED.posicion, recintos.posicion)
         RETURNING id`,
        [
          dto.recinto.codigo.trim().toUpperCase(),
          dto.recinto.nombre.trim(),
          dto.recinto.direccion?.trim() || null,
          dto.recinto.latitud ?? null,
          dto.recinto.longitud ?? null,
        ],
      );
      recintoId = Number(r.rows[0].id);
    }

    let cdlId: number | null = null;
    if (dto.cdlId !== undefined) {
      const cdl = await this.resolverCdl(dto.cdlId, undefined, undefined);
      cdlId = cdl.id;
    }

    try {
      const r = await this.db.pool.query(
        `INSERT INTO maletas
           (codigo_qr, recinto_id, cdl_id, ruta_id, chofer_id, transporte,
            descripcion, creada_por)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, codigo_qr`,
        [
          codigo,
          recintoId,
          cdlId,
          dto.rutaId ?? null,
          dto.choferId ?? null,
          dto.transporte?.trim() || null,
          dto.descripcion?.trim() || null,
          actor,
        ],
      );
      if (cdlId !== null) {
        await this.db.pool.query(
          `INSERT INTO maleta_eventos
             (maleta_id, tipo, estado_anterior, estado_nuevo, actor, metadata)
           VALUES ($1, 'registro', NULL, 'registrada', $2, $3::jsonb)`,
          [
            r.rows[0].id,
            actor,
            JSON.stringify({ origen: 'panel-web', cdlId }),
          ],
        );
      }
      // Igual que al registrarla en el CDL: ocupa una mesa libre de su recinto
      // (y hereda su notario y su ruta si ya están asignados).
      if (recintoId !== null) {
        const cliente = await this.db.pool.connect();
        try {
          await this.vincularMesa(cliente, r.rows[0].id, recintoId);
        } finally {
          cliente.release();
        }
      }
      return this.detalle(r.rows[0].codigo_qr);
    } catch (e: any) {
      if (e?.code === '23505') {
        throw new ConflictException(
          `Ya existe una maleta con el código ${codigo}`,
        );
      }
      throw e;
    }
  }

  /**
   * Primer escaneo en el CDL: registra la maleta y la deja en estado
   * `registrada`. Exige estar dentro de la geocerca del CDL.
   */
  async registrarEnCdl(
    dto: RegistrarMaletaDto,
    actor: string,
  ): Promise<any> {
    const codigo = this.codigoDesdePayload(dto.payload, false);
    if (!codigo) {
      throw new BadRequestException(
        'QR inválido: para registrar una maleta escanee su QR (el código escrito a mano no basta); la firma debe ser de un código emitido por el SMRE',
      );
    }

    const existe = await this.db.pool.query(
      `SELECT 1 FROM maletas WHERE codigo_qr = $1`,
      [codigo],
    );
    if ((existe.rowCount ?? 0) > 0) {
      throw new ConflictException(
        `La maleta ${codigo} ya está registrada. Escanee para continuar su cadena de estados.`,
      );
    }

    const cdl = await this.resolverCdl(
      dto.cdlId,
      dto.latitud,
      dto.longitud,
    );
    const geo = this.exigirGeocerca(cdl, dto.latitud, dto.longitud);

    let recinto: RecintoFila | null = null;
    if (dto.recintoCodigo?.trim()) {
      recinto = await this.recintoPorCodigo(dto.recintoCodigo);
      if (recinto.tipo !== 'recinto') {
        throw new BadRequestException(
          `${recinto.codigo} no es un recinto electoral`,
        );
      }
      await this.exigirNoDepurado(recinto.id);
    }

    // Alta de la maleta y su evento inicial en una sola transacción. Si dos
    // escaneos simultáneos intentan registrar el mismo QR, la restricción
    // UNIQUE decide y se responde con un conflicto claro.
    const cliente = await this.db.pool.connect();
    try {
      await cliente.query('BEGIN');

      const r = await cliente.query(
        `INSERT INTO maletas
           (codigo_qr, recinto_id, cdl_id, descripcion, creada_por, estado)
         VALUES ($1, $2, $3, $4, $5, 'registrada')
         RETURNING id`,
        [
          codigo,
          recinto?.id ?? null,
          cdl.id,
          dto.descripcion?.trim() || null,
          actor,
        ],
      );

      await cliente.query(
        `INSERT INTO maleta_eventos
           (maleta_id, tipo, estado_anterior, estado_nuevo, latitud, longitud,
            posicion, actor, metadata)
         VALUES ($1, 'registro', NULL, 'registrada',
                 $2::double precision, $3::double precision,
                 CASE WHEN $2::double precision IS NOT NULL
                           AND $3::double precision IS NOT NULL
                      THEN ST_SetSRID(
                             ST_MakePoint($3::double precision, $2::double precision),
                             4326
                           )::geography
                      ELSE NULL END,
                 $4, $5::jsonb)`,
        [
          r.rows[0].id,
          dto.latitud,
          dto.longitud,
          actor,
          JSON.stringify({
            lugar: 'cdl',
            lugarCodigo: cdl.codigo,
            lugarNombre: cdl.nombre,
            distanciaMetros: geo.distanciaMetros,
            radioMetros: RADIO_GEOCERCA_M,
            recintoCodigo: recinto?.codigo ?? null,
          }),
        ],
      );

      if (recinto) await this.vincularMesa(cliente, r.rows[0].id, recinto.id);

      await cliente.query('COMMIT');
    } catch (error: any) {
      await cliente.query('ROLLBACK');
      if (error?.code === '23505') {
        throw new ConflictException(
          `La maleta ${codigo} ya está registrada. Escanee para continuar su cadena de estados.`,
        );
      }
      throw error;
    } finally {
      cliente.release();
    }

    return {
      ...(await this.detalle(codigo)),
      registro: true,
      mensaje: `Maleta ${codigo} registrada en ${cdl.nombre} a ${geo.distanciaMetros} m.`,
    };
  }

  async listar(filtros: {
    estado?: string;
    rutaId?: string;
    q?: string;
    limit?: number;
  }): Promise<any[]> {
    const where: string[] = [];
    const params: any[] = [];

    if (filtros.estado) {
      params.push(filtros.estado);
      where.push(`m.estado = $${params.length}`);
    }
    if (filtros.rutaId) {
      params.push(filtros.rutaId);
      where.push(`m.ruta_id = $${params.length}`);
    }
    if (filtros.q) {
      params.push(`%${filtros.q.trim()}%`);
      where.push(
        `(m.codigo_qr ILIKE $${params.length} OR r.nombre ILIKE $${params.length} OR r.codigo ILIKE $${params.length} OR c.nombre ILIKE $${params.length})`,
      );
    }

    const limit = Math.min(Math.max(Number(filtros.limit) || 200, 1), 1000);
    params.push(limit);

    const sql = `
      SELECT
        m.id, m.codigo_qr, m.estado, m.ruta_id, m.chofer_id, m.descripcion,
        m.creada_por, m.creada_en, m.actualizada_en, m.transporte,
        m.cdl_id, m.recinto_id,
        (m.acta_key IS NOT NULL) AS tiene_acta_entrega,
        (m.acta_recojo_key IS NOT NULL) AS tiene_acta_recojo,
        r.codigo AS recinto_codigo,
        r.nombre AS recinto_nombre,
        r.direccion AS recinto_direccion,
        r.latitud AS recinto_latitud,
        r.longitud AS recinto_longitud,
        c.codigo AS cdl_codigo,
        c.nombre AS cdl_nombre,
        (SELECT count(*)::int FROM maleta_eventos e WHERE e.maleta_id = m.id) AS total_eventos,
        (SELECT max(e.creado_en) FROM maleta_eventos e WHERE e.maleta_id = m.id) AS ultimo_evento
      FROM maletas m
      LEFT JOIN recintos r ON r.id = m.recinto_id
      LEFT JOIN recintos c ON c.id = m.cdl_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY m.creada_en DESC
      LIMIT $${params.length}
    `;

    const r = await this.db.pool.query(sql, params);
    return r.rows.map((row) => ({
      ...row,
      cdl_id: row.cdl_id === null ? null : Number(row.cdl_id),
      recinto_id: row.recinto_id === null ? null : Number(row.recinto_id),
      estado_etiqueta: ETIQUETA_ESTADO[row.estado] ?? row.estado,
      qrPayload: this.payloadQr(row.codigo_qr),
      siguienteEvento: this.siguienteEvento(row.estado),
      siguienteEtiqueta: this.siguienteEvento(row.estado)
        ? TRANSICIONES[this.siguienteEvento(row.estado)!].etiqueta
        : null,
    }));
  }

  async detalle(codigo: string): Promise<any> {
    const r = await this.db.pool.query(
      `SELECT
         m.id, m.codigo_qr, m.estado, m.ruta_id, m.chofer_id, m.descripcion,
         m.creada_por, m.creada_en, m.actualizada_en, m.transporte,
         m.cdl_id, m.recinto_id, m.notario_id,
         nt.nombres || ' ' || nt.apellidos AS notario_nombre,
         ve.placa AS vehiculo_placa,
         (m.acta_key IS NOT NULL) AS tiene_acta_entrega,
         (m.acta_recojo_key IS NOT NULL) AS tiene_acta_recojo,
         r.codigo AS recinto_codigo,
         r.nombre AS recinto_nombre,
         r.direccion AS recinto_direccion,
         r.latitud AS recinto_latitud,
         r.longitud AS recinto_longitud,
         c.codigo AS cdl_codigo,
         c.nombre AS cdl_nombre,
         c.latitud AS cdl_latitud,
         c.longitud AS cdl_longitud
       FROM maletas m
       LEFT JOIN recintos r ON r.id = m.recinto_id
       LEFT JOIN recintos c ON c.id = m.cdl_id
       LEFT JOIN notarios nt ON nt.id = m.notario_id
       LEFT JOIN rutas ru ON ru.id = m.ruta_id
       LEFT JOIN vehiculos ve ON ve.id = ru.vehiculo_id
       WHERE m.codigo_qr = $1`,
      [codigo],
    );
    if (r.rowCount === 0) {
      throw new NotFoundException(`Maleta ${codigo} no encontrada`);
    }

    const maleta = r.rows[0];
    const ev = await this.db.pool.query(
      `SELECT id, tipo, estado_anterior, estado_nuevo, latitud, longitud,
              actor, (foto_key IS NOT NULL) AS tiene_foto,
              observaciones, metadata, creado_en
       FROM maleta_eventos
       WHERE maleta_id = $1
       ORDER BY creado_en ASC, id ASC`,
      [maleta.id],
    );

    const siguiente = this.siguienteEvento(maleta.estado);
    const lugarRequerido = siguiente ? TRANSICIONES[siguiente].lugar : null;

    return {
      ...maleta,
      cdl_id: maleta.cdl_id === null ? null : Number(maleta.cdl_id),
      recinto_id: maleta.recinto_id === null ? null : Number(maleta.recinto_id),
      estado_etiqueta: ETIQUETA_ESTADO[maleta.estado] ?? maleta.estado,
      qrPayload: this.payloadQr(maleta.codigo_qr),
      siguienteEvento: siguiente,
      siguienteEtiqueta: siguiente ? TRANSICIONES[siguiente].etiqueta : null,
      lugarRequerido,
      requiereRecinto: !maleta.recinto_id,
      radioMetros: RADIO_GEOCERCA_M,
      eventos: ev.rows,
    };
  }

  /**
   * Valida el QR y devuelve el siguiente paso. Si la maleta aún no existe,
   * informa que corresponde registrarla en el CDL (no lanza 404).
   */
  /**
   * Notario dueño del teléfono, con cuántas maletas le tocan (sus mesas) y
   * cuántas ya recibió en el CDL. null si quien escanea es del panel.
   */
  private async notarioDelUsuario(usuario?: any): Promise<{
    id: string; nombre: string; recinto_id: number | null; ruta_id: string | null;
    cupo: number; recibidas: number;
  } | null> {
    if (usuario?.tipo !== 'dispositivo' || !usuario?.sub) return null;
    const r = await this.db.pool.query(
      `SELECT n.id, n.nombres || ' ' || n.apellidos AS nombre, n.recinto_id, n.ruta_id,
              (SELECT count(*)::int FROM mesas m WHERE m.notario_id = n.id) AS cupo,
              (SELECT count(*)::int FROM maletas mt
                WHERE mt.notario_id = n.id AND mt.estado <> 'registrada') AS recibidas
       FROM notarios n WHERE n.chofer_id = $1 AND n.estado <> 'baja'`,
      [usuario.sub],
    );
    const n = r.rows[0];
    return n ? { ...n, recinto_id: n.recinto_id === null ? null : Number(n.recinto_id) } : null;
  }

  /**
   * El OEP no informa qué maleta va a cada recinto: al llegar, el notario
   * entrega tantas maletas como mesas tiene (cualquiera de las de su
   * vehículo) y quedan a su cargo. Devuelve el motivo si ya completó su cupo.
   */
  private cupoCompleto(n: { cupo: number; recibidas: number } | null): string | null {
    if (!n) return null;
    if (n.cupo === 0) return 'Usted no tiene maletas asignadas. Consulte con el TED.';
    if (n.recibidas >= n.cupo) {
      return `Ya entregó sus ${n.cupo} ${n.cupo === 1 ? 'maleta' : 'maletas'}. Esta maleta es de otro notario del vehículo.`;
    }
    return null;
  }

  /**
   * Al subir al bus, la maleta queda en el vehículo del notario que la
   * escanea. El vehículo lleva tantas maletas como mesas suman sus notarios.
   * Devuelve el motivo si no se puede subir; null si puede.
   */
  private async abordajeBloqueado(n: { ruta_id: string | null } | null): Promise<string | null> {
    if (!n) return null;
    if (!n.ruta_id) return 'Usted no tiene vehículo asignado. Consulte con la UGLE.';
    const v = await this.vehiculoDeRuta(n.ruta_id);
    if (v.cupo === 0) return 'Su vehículo no tiene maletas asignadas. Consulte con el TED.';
    if (v.abordo >= v.cupo) {
      return `El vehículo${v.placa ? ` ${v.placa}` : ''} ya lleva sus ${v.cupo} ${v.cupo === 1 ? 'maleta' : 'maletas'}.`;
    }
    return null;
  }

  /** Cupo (mesas de sus notarios) y maletas ya subidas de un vehículo. */
  private async vehiculoDeRuta(rutaId: string): Promise<{ cupo: number; abordo: number; placa: string | null }> {
    const r = await this.db.pool.query(
      `SELECT (SELECT count(*)::int FROM mesas m JOIN notarios n ON n.id = m.notario_id
               WHERE n.ruta_id = $1 AND n.estado <> 'baja') AS cupo,
              (SELECT count(*)::int FROM maletas mt
               WHERE mt.ruta_id = $1 AND mt.estado NOT IN ('registrada', 'en_custodia')) AS abordo,
              (SELECT v.placa FROM rutas ru JOIN vehiculos v ON v.id = ru.vehiculo_id WHERE ru.id = $1) AS placa`,
      [rutaId],
    );
    return r.rows[0];
  }

  /**
   * Desde la app, un notario solo opera las maletas a su cargo. Devuelve el
   * motivo si la maleta la recibió otro notario; null si puede.
   * Los usuarios del panel y los teléfonos sin notario no se restringen.
   */
  private async ajenaParaNotario(maletaId: string, usuario?: any): Promise<string | null> {
    if (usuario?.tipo !== 'dispositivo' || !usuario?.sub) return null;
    const r = await this.db.pool.query(
      `SELECT yo.id AS yo, yo.nombres || ' ' || yo.apellidos AS yo_nombre, yo.ruta_id AS mi_ruta,
              COALESCE(mt.notario_id, m.notario_id) AS duenio, rc.nombre AS recinto,
              d.nombres || ' ' || d.apellidos AS duenio_nombre,
              mt.codigo_qr, mt.estado, mt.ruta_id, v.placa
       FROM notarios yo
       LEFT JOIN maletas mt ON mt.id = $2
       LEFT JOIN mesas m ON m.maleta_id = $2
       LEFT JOIN recintos rc ON rc.id = COALESCE(mt.recinto_id, m.recinto_id)
       LEFT JOIN notarios d ON d.id = COALESCE(mt.notario_id, m.notario_id)
       LEFT JOIN rutas ru ON ru.id = mt.ruta_id
       LEFT JOIN vehiculos v ON v.id = ru.vehiculo_id
       WHERE yo.chofer_id = $1 AND yo.estado <> 'baja'`,
      [usuario.sub, maletaId],
    );
    const f = r.rows[0];
    if (!f) return null;
    if (f.duenio && f.duenio !== f.yo) {
      return `Esta maleta está a cargo de ${f.duenio_nombre}${f.recinto ? ` (${f.recinto})` : ''}. ` +
        'Escanee solo las maletas de su vehículo.';
    }
    // Ya subió a otro bus: no es de este vehículo. Se avisa al TED.
    if (f.estado === 'en_camino' && f.ruta_id && f.ruta_id !== f.mi_ruta) {
      await this.alertarOtroVehiculo(usuario.sub, f);
      return `Esta maleta viaja en otro vehículo${f.placa ? ` (${f.placa})` : ''}. ` +
        'Escanee solo las maletas de su vehículo. Se avisó al TED.';
    }
    return null;
  }

  /** Un notario escaneó una maleta que viaja en otro vehículo (una alerta abierta por maleta). */
  private async alertarOtroVehiculo(
    choferId: string,
    f: { yo_nombre: string; mi_ruta: string | null; codigo_qr: string; placa: string | null; ruta_id: string },
  ): Promise<void> {
    const r = await this.db.pool.query(
      `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
       SELECT 'maleta_otro_vehiculo', 'alta', $1::uuid, $2::uuid, $3, $4::jsonb
       WHERE NOT EXISTS (
         SELECT 1 FROM alertas WHERE tipo = 'maleta_otro_vehiculo' AND estado = 'abierta'
           AND metadata->>'codigo' = $5)
       RETURNING *`,
      [
        choferId,
        f.mi_ruta,
        `${f.yo_nombre} escaneó la maleta ${f.codigo_qr}, que viaja en el vehículo ${f.placa ?? 'de otra ruta'}.`,
        JSON.stringify({ codigo: f.codigo_qr, rutaMaleta: f.ruta_id, placaMaleta: f.placa }),
        f.codigo_qr,
      ],
    );
    if (r.rows[0]) this.gateway.broadcastAlerta(r.rows[0]);
  }

  /**
   * El notario intentó dejar una maleta lejos de su recinto: se rechaza y se
   * avisa al centro de monitoreo (una alerta abierta por maleta).
   */
  private async alertarFueraDelRecinto(
    usuario: any,
    notario: { id: string; nombre: string; ruta_id: string | null },
    codigo: string,
    lugar: RecintoFila,
    distancia: number,
    lat?: number,
    lon?: number,
  ): Promise<void> {
    const r = await this.db.pool.query(
      `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
       SELECT 'maleta_fuera_del_recinto', 'alta', $1::uuid, $2::uuid, $3, $4::jsonb
       WHERE NOT EXISTS (
         SELECT 1 FROM alertas WHERE tipo = 'maleta_fuera_del_recinto' AND estado = 'abierta'
           AND metadata->>'codigo' = $5)
       RETURNING *`,
      [
        usuario.sub,
        notario.ruta_id,
        `${notario.nombre} escaneó la maleta ${codigo} a ${distancia} m de ${lugar.nombre}, su recinto. No se asignó.`,
        JSON.stringify({ codigo, notarioId: notario.id, recinto: lugar.codigo, distanciaMetros: distancia, lat, lon }),
        codigo,
      ],
    );
    if (r.rows[0]) this.gateway.broadcastAlerta(r.rows[0]);
  }

  async validar(dto: ValidarQrDto, usuario?: any): Promise<any> {
    const codigo = this.codigoDesdePayload(dto.payload);
    if (!codigo) {
      throw new BadRequestException(
        'QR inválido: la firma no coincide con un código emitido por el SMRE',
      );
    }

    let maleta: any | null = null;
    try {
      maleta = await this.detalle(codigo);
    } catch (e) {
      if (!(e instanceof NotFoundException)) throw e;
    }

    if (!maleta) {
      const cdl = await this.resolverCdl(
        dto.cdlId,
        dto.latitud,
        dto.longitud,
      );
      const geo = this.evaluarGeocerca(cdl, dto.latitud, dto.longitud);
      return {
        valido: true,
        existe: false,
        codigo,
        maleta: null,
        estado: null,
        estadoEtiqueta: null,
        siguienteEvento: 'registro',
        siguienteEtiqueta: 'Registrar la maleta en el CDL',
        lugarRequerido: 'cdl',
        lugar: cdl,
        ...geo,
        puedeAvanzar: geo.dentroDelRadio,
        mensaje: geo.dentroDelRadio
          ? `Maleta nueva. Puede registrarla en ${cdl.nombre} (${geo.distanciaMetros} m).`
          : geo.sinUbicacion
            ? `Maleta nueva. Active el GPS para validar la geocerca de ${cdl.nombre}.`
            : `Maleta nueva, pero está a ${geo.distanciaMetros} m de ${cdl.nombre}. Acérquese a menos de ${RADIO_GEOCERCA_M} m.`,
      };
    }

    const notario = await this.notarioDelUsuario(usuario);
    // El notario no marca la salida del CDL: escanea al subir la maleta al bus.
    let siguiente = this.siguienteEvento(maleta.estado);
    if (notario && siguiente === 'salida_cdl') siguiente = 'en_camino';
    const lugarRequerido = siguiente ? TRANSICIONES[siguiente].lugar : null;
    // La maleta va al recinto del notario que la lleva (el OEP no lo informa antes).
    const recintoDestino: number | null = maleta.recinto_id ?? notario?.recinto_id ?? null;

    let lugar: RecintoFila | null = null;
    if (lugarRequerido === 'cdl' && maleta.cdl_id !== null) {
      lugar = await this.lugarPorId(maleta.cdl_id);
    } else if (lugarRequerido === 'recinto' && recintoDestino !== null) {
      lugar = await this.lugarPorId(recintoDestino);
    } else if (lugarRequerido === 'cdl') {
      lugar = await this.resolverCdl(dto.cdlId, dto.latitud, dto.longitud);
    }

    const geo = this.evaluarGeocerca(lugar, dto.latitud, dto.longitud);
    const puedeAvanzar =
      geo.dentroDelRadio &&
      siguiente !== null &&
      (lugarRequerido !== 'recinto' || recintoDestino !== null);

    let mensaje: string;
    if (!siguiente) {
      mensaje = 'La cadena de estados está completa (maleta en CDL).';
    } else if (lugarRequerido === 'recinto' && recintoDestino === null) {
      mensaje = notario
        ? 'Usted no tiene recinto asignado. Consulte con el TED.'
        : 'La maleta no tiene recinto destino. Asígnelo al marcar «en camino» desde el CDL.';
    } else if (geo.sinUbicacion) {
      mensaje = 'Active el GPS para validar la geocerca de 300 m.';
    } else if (!geo.dentroDelRadio && siguiente === 'llegada_recinto' && notario) {
      mensaje = `No está en su recinto: está a ${geo.distanciaMetros} m de ${lugar?.nombre}. ` +
        'La maleta no se asignó y se avisó al TED.';
      await this.alertarFueraDelRecinto(usuario, notario, codigo, lugar!, geo.distanciaMetros!, dto.latitud, dto.longitud);
    } else if (!geo.dentroDelRadio) {
      mensaje = `Está a ${geo.distanciaMetros} m de ${lugar?.nombre}. Debe estar a ${RADIO_GEOCERCA_M} m o menos.`;
    } else if (siguiente === 'llegada_recinto' && notario && !maleta.recinto_id) {
      mensaje = `Está en ${lugar?.nombre} (${geo.distanciaMetros} m). Al confirmar, la maleta queda asignada a este recinto.`;
    } else if (siguiente === 'en_camino' && notario) {
      mensaje = `Está en ${lugar?.nombre} (${geo.distanciaMetros} m). Al confirmar, la maleta queda en su vehículo.`;
    } else {
      mensaje = `Dentro de la geocerca (${geo.distanciaMetros} m). Corresponde: ${TRANSICIONES[siguiente].etiqueta}.`;
    }

    const ajena =
      (await this.ajenaParaNotario(maleta.id, usuario)) ??
      (siguiente === 'en_camino' ? await this.abordajeBloqueado(notario) : null) ??
      (siguiente === 'llegada_recinto' ? this.cupoCompleto(notario) : null);
    return {
      valido: true,
      existe: true,
      codigo,
      maleta,
      estado: maleta.estado,
      estadoEtiqueta: ETIQUETA_ESTADO[maleta.estado] ?? maleta.estado,
      siguienteEvento: siguiente,
      siguienteEtiqueta: siguiente ? TRANSICIONES[siguiente].etiqueta : null,
      lugarRequerido,
      lugar,
      ...geo,
      puedeAvanzar: puedeAvanzar && !ajena,
      esAjena: !!ajena,
      mensaje: ajena ?? mensaje,
    };
  }

  async registrarEvento(
    codigo: string,
    dto: EventoMaletaDto,
    actor: string,
    file?: Express.Multer.File,
    usuario?: any,
    hora: HoraEvento = { valor: null, origen: 'servidor' },
  ): Promise<any> {
    const actual = await this.detalle(codigo);
    const ajena = await this.ajenaParaNotario(actual.id, usuario);
    if (ajena) throw new ForbiddenException(ajena);
    const notario = await this.notarioDelUsuario(usuario);
    // Un celular de notario sin notario activo no puede mover maletas: sin él
    // no se aplicarían las reglas de maleta ajena, cupo ni abordaje.
    if (usuario?.tipo === 'dispositivo' && usuario?.rol === 'chofer' && !notario) {
      throw new ForbiddenException('Este celular no está vinculado a un notario activo.');
    }
    if (notario) {
      // Versiones anteriores de la app marcaban "salida del CDL": ahora el
      // notario sube la maleta al bus. El recinto lo decide su llegada.
      dto = { ...dto, recintoCodigo: undefined, tipo: dto.tipo === 'salida_cdl' ? 'en_camino' : dto.tipo };
      const bloqueo =
        dto.tipo === 'en_camino' ? await this.abordajeBloqueado(notario)
          : dto.tipo === 'llegada_recinto' ? this.cupoCompleto(notario)
            : null;
      if (bloqueo) throw new ConflictException(bloqueo);
    }

    if (dto.tipo === 'registro') {
      throw new BadRequestException(
        'El registro inicial se hace con POST /maletas/registrar',
      );
    }

    const transicion =
      dto.tipo === 'observacion' ? null : TRANSICIONES[dto.tipo];
    if (dto.tipo !== 'observacion' && !transicion) {
      throw new BadRequestException(`Tipo de evento inválido: ${dto.tipo}`);
    }

    let nuevoEstado = actual.estado;
    if (transicion) {
      if (!transicion.desde.includes(actual.estado)) {
        throw new ConflictException(
          `No se puede registrar "${transicion.etiqueta}" desde el estado ${ETIQUETA_ESTADO[actual.estado] ?? actual.estado}`,
        );
      }
      nuevoEstado = transicion.hacia;
    }

    // Asignación del recinto destino al salir del CDL.
    let nuevoRecintoId: number | null = null;
    if (dto.tipo === 'en_camino' && dto.recintoCodigo?.trim()) {
      const destino = await this.recintoPorCodigo(dto.recintoCodigo);
      if (destino.tipo !== 'recinto') {
        throw new BadRequestException(
          `${destino.codigo} no es un recinto electoral`,
        );
      }
      await this.exigirNoDepurado(destino.id);
      nuevoRecintoId = destino.id;
    } else if (dto.recintoCodigo?.trim()) {
      const esperado = (actual.recinto_codigo || '').toUpperCase();
      const recibido = dto.recintoCodigo.trim().toUpperCase();
      if (esperado && esperado !== recibido) {
        throw new ConflictException(
          `La maleta ${codigo} está asignada al recinto ${esperado}, no a ${recibido}`,
        );
      }
    }

    if (file && !MIMES_PERMITIDOS.includes(file.mimetype)) {
      throw new BadRequestException(
        `Formato de acta no permitido (${file.mimetype}). Use JPG, PNG, WEBP o PDF.`,
      );
    }
    if (file && !firmaValida(file.buffer, file.mimetype)) {
      throw new BadRequestException(
        'El contenido del acta no coincide con el formato declarado.',
      );
    }

    let fotoKey: string | null = null;
    if (file) {
      const ext =
        file.mimetype === 'application/pdf'
          ? 'pdf'
          : file.mimetype === 'image/png'
            ? 'png'
            : file.mimetype === 'image/webp'
              ? 'webp'
              : 'jpg';
      fotoKey = `maletas/${actual.id}/${dto.tipo}-${Date.now()}.${ext}`;
      await this.storage.guardar(fotoKey, file.buffer, file.mimetype);
    }

    // Geocerca obligatoria (solo observaciones quedan exentas).
    let geocerca: { distanciaMetros: number; dentroDelRadio: true } | null =
      null;
    let lugar: RecintoFila | null = null;
    if (transicion) {
      if (transicion.lugar === 'cdl') {
        lugar =
          actual.cdl_id !== null
            ? await this.lugarPorId(actual.cdl_id)
            : await this.resolverCdl(
                dto.cdlId,
                dto.latitud,
                dto.longitud,
              );
      } else {
        const recintoId = nuevoRecintoId ?? actual.recinto_id ?? notario?.recinto_id ?? null;
        if (recintoId === null) {
          throw new BadRequestException(
            notario
              ? 'Usted no tiene recinto asignado. Consulte con el TED.'
              : 'La maleta no tiene recinto destino. Seleccione uno antes de continuar.',
          );
        }
        lugar = await this.lugarPorId(recintoId);
      }
      try {
        geocerca = this.exigirGeocerca(lugar, dto.latitud, dto.longitud);
      } catch (e) {
        if (dto.tipo === 'llegada_recinto' && notario && dto.latitud !== undefined && dto.longitud !== undefined &&
            lugar.latitud !== null && lugar.longitud !== null) {
          const d = Math.round(distanciaMetros(Number(dto.latitud), Number(dto.longitud), lugar.latitud, lugar.longitud));
          await this.alertarFueraDelRecinto(usuario, notario, codigo, lugar, d, dto.latitud, dto.longitud);
          throw new ForbiddenException(
            `No está en su recinto: está a ${d} m de ${lugar.nombre}. La maleta no se asignó y se avisó al TED.`,
          );
        }
        throw e;
      }
    }

    const sets: string[] = ['estado = $2', 'actualizada_en = now()'];
    const params: any[] = [actual.id, nuevoEstado];
    if (nuevoRecintoId !== null) {
      params.push(nuevoRecintoId);
      sets.push(`recinto_id = $${params.length}`);
    }
    // Al subirla al bus, la maleta queda en el vehículo (todavía sin notario).
    if (dto.tipo === 'en_camino' && notario?.ruta_id) {
      params.push(notario.ruta_id);
      sets.push(`ruta_id = $${params.length}`);
    }
    // Al bajarla en el recinto, queda a cargo del notario y asignada al recinto.
    if (dto.tipo === 'llegada_recinto' && notario) {
      params.push(notario.id);
      sets.push(`notario_id = $${params.length}`);
    }
    if (dto.tipo === 'llegada_recinto' && actual.recinto_id === null && lugar) {
      params.push(lugar.id);
      sets.push(`recinto_id = $${params.length}`);
    }
    if (dto.transporte?.trim()) {
      params.push(dto.transporte.trim());
      sets.push(`transporte = $${params.length}`);
    }
    if (fotoKey && dto.tipo === 'llegada_recinto') {
      params.push(fotoKey, file!.mimetype);
      sets.push(`acta_key = $${params.length - 1}`);
      sets.push(`acta_mime = $${params.length}`);
    }
    if (fotoKey && dto.tipo === 'salida_recinto') {
      params.push(fotoKey, file!.mimetype);
      sets.push(`acta_recojo_key = $${params.length - 1}`);
      sets.push(`acta_recojo_mime = $${params.length}`);
    }

    // Actualización condicional: solo avanza si el estado sigue siendo el que
    // se leyó al inicio. Evita que dos escaneos simultáneos salten la cadena.
    params.push(actual.estado);
    const paramEstado = params.length;

    const metadata = {
      lugar: transicion?.lugar ?? null,
      lugarCodigo: lugar?.codigo ?? null,
      lugarNombre: lugar?.nombre ?? null,
      distanciaMetros: geocerca?.distanciaMetros ?? null,
      radioMetros: RADIO_GEOCERCA_M,
      dentroDelRadio: geocerca?.dentroDelRadio ?? null,
      recintoCodigo: dto.recintoCodigo ?? actual.recinto_codigo,
      transporte: dto.transporte?.trim() || actual.transporte || null,
      archivoBytes: file?.size ?? null,
      almacenamiento: this.storage.driverActual,
      hora: {
        origen: hora.origen,
        capturadoEn: hora.capturadoEn ?? null,
        desfaseSegundos: hora.desfaseSegundos ?? null,
        motivo: hora.motivo ?? null,
      },
    };

    // Estado + evento en una sola transacción: no puede quedar estado nuevo
    // sin su evento de bitácora (ni al revés).
    const cliente = await this.db.pool.connect();
    try {
      await cliente.query('BEGIN');

      const actualizacion = await cliente.query(
        `UPDATE maletas SET ${sets.join(', ')}
         WHERE id = $1 AND estado = $${paramEstado}`,
        params,
      );
      if ((actualizacion.rowCount ?? 0) === 0) {
        throw new ConflictException(
          `La maleta ${codigo} cambió de estado mientras se procesaba el evento. Actualice y vuelva a escanear.`,
        );
      }

      await cliente.query(
        `INSERT INTO maleta_eventos
           (maleta_id, tipo, estado_anterior, estado_nuevo, latitud, longitud,
            posicion, actor, foto_key, foto_mime, observaciones, metadata, creado_en)
         VALUES ($1, $2, $3, $4,
                 $5::double precision, $6::double precision,
                 CASE WHEN $5::double precision IS NOT NULL
                           AND $6::double precision IS NOT NULL
                      THEN ST_SetSRID(
                             ST_MakePoint($6::double precision, $5::double precision),
                             4326
                           )::geography
                      ELSE NULL END,
                 $7, $8, $9, $10, $11::jsonb,
                 -- Hora real del escaneo; nunca antes del evento anterior de la
                 -- maleta, para que la cadena se lea siempre en orden.
                 GREATEST(COALESCE($12::timestamptz, now()),
                          COALESCE((SELECT max(creado_en) FROM maleta_eventos WHERE maleta_id = $1), '-infinity'::timestamptz)))`,
        [
          actual.id,
          dto.tipo,
          actual.estado,
          nuevoEstado,
          dto.latitud ?? null,
          dto.longitud ?? null,
          actor,
          fotoKey,
          file?.mimetype ?? null,
          dto.observaciones?.trim() || null,
          JSON.stringify(metadata),
          hora.valor ? hora.valor.toISOString() : null,
        ],
      );

      if (nuevoRecintoId !== null) await this.vincularMesa(cliente, actual.id, nuevoRecintoId);

      await cliente.query('COMMIT');
    } catch (error) {
      await cliente.query('ROLLBACK');
      throw error;
    } finally {
      cliente.release();
    }

    const detalle = await this.detalle(codigo);
    return {
      ...detalle,
      advertencia: null,
      mensaje: transicion
        ? `Estado actualizado a "${ETIQUETA_ESTADO[nuevoEstado]}" (${geocerca?.distanciaMetros} m de ${lugar?.nombre}).`
        : 'Observación registrada.',
    };
  }

  async estadisticas(): Promise<any> {
    const r = await this.db.pool.query(
      `SELECT
         count(*)::int AS total,
         count(*) FILTER (WHERE estado = 'registrada')::int AS registradas,
         count(*) FILTER (WHERE estado = 'en_custodia')::int AS en_custodia,
         count(*) FILTER (WHERE estado = 'en_camino')::int AS en_camino,
         count(*) FILTER (WHERE estado = 'en_recinto')::int AS en_recinto,
         count(*) FILTER (WHERE estado = 'en_retorno')::int AS en_retorno,
         count(*) FILTER (WHERE estado = 'en_cdl')::int AS en_cdl,
         count(*) FILTER (WHERE recinto_id IS NOT NULL)::int AS con_destino,
         count(*) FILTER (WHERE acta_key IS NOT NULL)::int AS con_acta_entrega,
         count(*) FILTER (WHERE acta_recojo_key IS NOT NULL)::int AS con_acta_recojo
       FROM maletas`,
    );
    const ev = await this.db.pool.query(
      `SELECT count(*)::int AS eventos_hoy
       FROM maleta_eventos
       WHERE creado_en >= date_trunc('day', now())`,
    );
    return { ...r.rows[0], ...ev.rows[0] };
  }

  async qrPng(codigo: string): Promise<Buffer> {
    await this.detalle(codigo);
    return QRCode.toBuffer(this.payloadQr(codigo), {
      type: 'png',
      width: 640,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
  }

  async obtenerActa(
    codigo: string,
    tipo: 'entrega' | 'recojo',
  ): Promise<{ buffer: Buffer; mime: string }> {
    const columna = tipo === 'recojo' ? 'acta_recojo_key' : 'acta_key';
    const mimeCol = tipo === 'recojo' ? 'acta_recojo_mime' : 'acta_mime';
    const r = await this.db.pool.query(
      `SELECT ${columna} AS key, ${mimeCol} AS mime
       FROM maletas WHERE codigo_qr = $1`,
      [codigo],
    );
    if (r.rowCount === 0) {
      throw new NotFoundException(`Maleta ${codigo} no encontrada`);
    }
    const key = r.rows[0].key;
    if (!key) {
      throw new NotFoundException(
        `La maleta ${codigo} no tiene acta de ${tipo} registrada`,
      );
    }
    const buffer = await this.storage.leer(key);
    if (!buffer) {
      throw new NotFoundException('El archivo del acta no está disponible');
    }
    return { buffer, mime: r.rows[0].mime || 'application/octet-stream' };
  }
}
