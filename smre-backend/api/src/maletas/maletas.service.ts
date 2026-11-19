import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import * as QRCode from 'qrcode';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';
import { CrearMaletaDto } from './dto/crear-maleta.dto';
import { EventoMaletaDto } from './dto/evento-maleta.dto';
import { ValidarQrDto } from './dto/validar-qr.dto';

const TRANSICIONES: Record<
  string,
  { desde: string[]; hacia: string; etiqueta: string }
> = {
  entrega: {
    desde: ['armada'],
    hacia: 'entregada',
    etiqueta: 'entrega en el recinto',
  },
  recojo: {
    desde: ['entregada'],
    hacia: 'recogida',
    etiqueta: 'recojo de la maleta',
  },
  verificacion: {
    desde: ['recogida'],
    hacia: 'verificada',
    etiqueta: 'verificación en el CDL',
  },
};

const MIMES_PERMITIDOS = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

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

/**
 * Trazabilidad de maletas electorales:
 *  - QR firmado con HMAC-SHA256 (anti-falsificación).
 *  - Máquina de estados: armada → entregada → recogida → verificada.
 *  - Validación de asignación por recinto y geocerca.
 *  - Actas de entrega/recojo almacenadas en local o MinIO.
 */
@Injectable()
export class MaletasService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  // ---------- Firma del QR ----------

  private secreto(): string {
    return process.env.QR_SECRET || 'smre-qr-2026-cambiar-en-produccion';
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

  private codigoDesdePayload(payload: string): string | null {
    const partes = String(payload || '').trim().split('|');
    if (partes.length !== 3 || partes[0] !== 'SMRE1') return null;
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
    if (estado === 'armada') return 'entrega';
    if (estado === 'entregada') return 'recojo';
    if (estado === 'recogida') return 'verificacion';
    return null;
  }

  // ---------- Operaciones ----------

  async crear(dto: CrearMaletaDto, actor: string): Promise<any> {
    const codigo = (dto.codigoQr?.trim() || this.generarCodigo()).toUpperCase();

    let recintoId: number | null = null;
    if (dto.recinto) {
      const r = await this.db.pool.query(
        `INSERT INTO recintos (codigo, nombre, direccion, latitud, longitud, posicion)
         VALUES ($1::text, $2::text, $3::text,
                 $4::double precision, $5::double precision,
                 CASE WHEN $4::double precision IS NOT NULL
                           AND $5::double precision IS NOT NULL
                      THEN ST_SetSRID(
                             ST_MakePoint($5::double precision, $4::double precision),
                             4326
                           )::geography
                      ELSE NULL END)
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
      recintoId = r.rows[0].id;
    }

    try {
      const r = await this.db.pool.query(
        `INSERT INTO maletas
           (codigo_qr, recinto_id, ruta_id, chofer_id, descripcion, creada_por)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, codigo_qr`,
        [
          codigo,
          recintoId,
          dto.rutaId ?? null,
          dto.choferId ?? null,
          dto.descripcion?.trim() || null,
          actor,
        ],
      );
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
        `(m.codigo_qr ILIKE $${params.length} OR r.nombre ILIKE $${params.length} OR r.codigo ILIKE $${params.length})`,
      );
    }

    const limit = Math.min(Math.max(Number(filtros.limit) || 200, 1), 1000);
    params.push(limit);

    const sql = `
      SELECT
        m.id, m.codigo_qr, m.estado, m.ruta_id, m.chofer_id, m.descripcion,
        m.creada_por, m.creada_en, m.actualizada_en,
        (m.acta_key IS NOT NULL) AS tiene_acta_entrega,
        (m.acta_recojo_key IS NOT NULL) AS tiene_acta_recojo,
        r.codigo AS recinto_codigo,
        r.nombre AS recinto_nombre,
        r.direccion AS recinto_direccion,
        r.latitud AS recinto_latitud,
        r.longitud AS recinto_longitud,
        (SELECT count(*)::int FROM maleta_eventos e WHERE e.maleta_id = m.id) AS total_eventos,
        (SELECT max(e.creado_en) FROM maleta_eventos e WHERE e.maleta_id = m.id) AS ultimo_evento
      FROM maletas m
      LEFT JOIN recintos r ON r.id = m.recinto_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY m.creada_en DESC
      LIMIT $${params.length}
    `;

    const r = await this.db.pool.query(sql, params);
    return r.rows.map((row) => ({
      ...row,
      qrPayload: this.payloadQr(row.codigo_qr),
      siguienteEvento: this.siguienteEvento(row.estado),
    }));
  }

  async detalle(codigo: string): Promise<any> {
    const r = await this.db.pool.query(
      `SELECT
         m.id, m.codigo_qr, m.estado, m.ruta_id, m.chofer_id, m.descripcion,
         m.creada_por, m.creada_en, m.actualizada_en,
         (m.acta_key IS NOT NULL) AS tiene_acta_entrega,
         (m.acta_recojo_key IS NOT NULL) AS tiene_acta_recojo,
         r.codigo AS recinto_codigo,
         r.nombre AS recinto_nombre,
         r.direccion AS recinto_direccion,
         r.latitud AS recinto_latitud,
         r.longitud AS recinto_longitud
       FROM maletas m
       LEFT JOIN recintos r ON r.id = m.recinto_id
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

    return {
      ...maleta,
      qrPayload: this.payloadQr(maleta.codigo_qr),
      siguienteEvento: this.siguienteEvento(maleta.estado),
      eventos: ev.rows,
    };
  }

  async validar(dto: ValidarQrDto): Promise<any> {
    const codigo = this.codigoDesdePayload(dto.payload);
    if (!codigo) {
      throw new BadRequestException(
        'QR inválido: la firma no coincide con un código emitido por el SMRE',
      );
    }

    const maleta = await this.detalle(codigo);
    const siguiente = this.siguienteEvento(maleta.estado);

    let distancia: number | null = null;
    let dentroDelRecinto: boolean | null = null;
    if (
      dto.latitud !== undefined &&
      dto.longitud !== undefined &&
      maleta.recinto_latitud !== null &&
      maleta.recinto_longitud !== null
    ) {
      distancia = Math.round(
        distanciaMetros(
          Number(dto.latitud),
          Number(dto.longitud),
          Number(maleta.recinto_latitud),
          Number(maleta.recinto_longitud),
        ),
      );
      dentroDelRecinto = distancia <= 300;
    }

    return {
      valido: true,
      codigo,
      maleta,
      siguienteEvento: siguiente,
      mensaje: siguiente
        ? `Maleta válida. Corresponde registrar: ${siguiente}.`
        : 'Maleta verificada; no quedan eventos pendientes.',
      distanciaRecintoMetros: distancia,
      dentroDelRecinto,
    };
  }

  async registrarEvento(
    codigo: string,
    dto: EventoMaletaDto,
    actor: string,
    file?: Express.Multer.File,
  ): Promise<any> {
    const actual = await this.detalle(codigo);

    if (dto.recintoCodigo) {
      const esperado = (actual.recinto_codigo || '').toUpperCase();
      const recibido = dto.recintoCodigo.trim().toUpperCase();
      if (esperado && esperado !== recibido) {
        throw new ConflictException(
          `La maleta ${codigo} está asignada al recinto ${esperado}, no a ${recibido}`,
        );
      }
    }

    let nuevoEstado = actual.estado;
    if (dto.tipo !== 'observacion') {
      const t = TRANSICIONES[dto.tipo];
      if (!t) throw new BadRequestException(`Tipo de evento inválido: ${dto.tipo}`);
      if (!t.desde.includes(actual.estado)) {
        throw new ConflictException(
          `No se puede registrar "${t.etiqueta}" desde el estado ${actual.estado}`,
        );
      }
      nuevoEstado = t.hacia;
    }

    if (file && !MIMES_PERMITIDOS.includes(file.mimetype)) {
      throw new BadRequestException(
        `Formato de acta no permitido (${file.mimetype}). Use JPG, PNG, WEBP o PDF.`,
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

    let distancia: number | null = null;
    let dentroDelRecinto: boolean | null = null;
    if (
      dto.latitud !== undefined &&
      dto.longitud !== undefined &&
      actual.recinto_latitud !== null &&
      actual.recinto_longitud !== null
    ) {
      distancia = Math.round(
        distanciaMetros(
          Number(dto.latitud),
          Number(dto.longitud),
          Number(actual.recinto_latitud),
          Number(actual.recinto_longitud),
        ),
      );
      dentroDelRecinto = distancia <= 300;
    }

    const sets: string[] = ['estado = $2', 'actualizada_en = now()'];
    const params: any[] = [actual.id, nuevoEstado];
    if (fotoKey && dto.tipo === 'entrega') {
      params.push(fotoKey, file!.mimetype);
      sets.push(`acta_key = $${params.length - 1}`);
      sets.push(`acta_mime = $${params.length}`);
    }
    if (fotoKey && dto.tipo === 'recojo') {
      params.push(fotoKey, file!.mimetype);
      sets.push(`acta_recojo_key = $${params.length - 1}`);
      sets.push(`acta_recojo_mime = $${params.length}`);
    }

    await this.db.pool.query(
      `UPDATE maletas SET ${sets.join(', ')} WHERE id = $1`,
      params,
    );

    const metadata = {
      recintoCodigo: actual.recinto_codigo,
      distanciaRecintoMetros: distancia,
      dentroDelRecinto,
      archivoBytes: file?.size ?? null,
      almacenamiento: this.storage.driverActual,
    };

    await this.db.pool.query(
      `INSERT INTO maleta_eventos
         (maleta_id, tipo, estado_anterior, estado_nuevo, latitud, longitud,
          posicion, actor, foto_key, foto_mime, observaciones, metadata)
       VALUES ($1, $2, $3, $4,
               $5::double precision, $6::double precision,
               CASE WHEN $5::double precision IS NOT NULL
                         AND $6::double precision IS NOT NULL
                    THEN ST_SetSRID(
                           ST_MakePoint($6::double precision, $5::double precision),
                           4326
                         )::geography
                    ELSE NULL END,
               $7, $8, $9, $10, $11)`,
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
      ],
    );

    return {
      ...(await this.detalle(codigo)),
      advertencia:
        dentroDelRecinto === false
          ? `El registro se guardó, pero el dispositivo está a ${distancia} m del recinto (umbral 300 m).`
          : null,
    };
  }

  async estadisticas(): Promise<any> {
    const r = await this.db.pool.query(
      `SELECT
         count(*)::int AS total,
         count(*) FILTER (WHERE estado = 'armada')::int AS armadas,
         count(*) FILTER (WHERE estado = 'entregada')::int AS entregadas,
         count(*) FILTER (WHERE estado = 'recogida')::int AS recogidas,
         count(*) FILTER (WHERE estado = 'verificada')::int AS verificadas,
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
