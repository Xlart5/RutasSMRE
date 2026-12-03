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
import { capacidadMaletas, ConfigCarga } from './capacidad';
import { GuardarModeloDto, GuardarVehiculoDto, ImportarVehiculosDto } from './dto/ugle.dto';
import { ESQUEMA_UGLE } from './esquema-ugle';

export type FiltrosVehiculos = {
  q?: string;
  tipo?: string;
  estado?: string;
  page?: number;
  limit?: number;
};

const MODELO_A_COLUMNA: Array<[keyof GuardarModeloDto, string]> = [
  ['marca', 'marca'], ['modelo', 'modelo'], ['tipo', 'tipo'], ['anioDesde', 'anio_desde'],
  ['anioHasta', 'anio_hasta'], ['largoMm', 'largo_mm'], ['anchoMm', 'ancho_mm'], ['altoMm', 'alto_mm'],
  ['cargaLargoCm', 'carga_largo_cm'], ['cargaAnchoCm', 'carga_ancho_cm'], ['cargaAltoCm', 'carga_alto_cm'],
  ['volumenCargaL', 'volumen_carga_l'], ['asientos', 'asientos'], ['cargaMaxKg', 'carga_max_kg'],
  ['verificado', 'verificado'], ['fuente', 'fuente'],
];

const VEHICULO_A_COLUMNA: Array<[keyof GuardarVehiculoDto, string]> = [
  ['placa', 'placa'], ['modeloId', 'modelo_id'], ['tipo', 'tipo'], ['marca', 'marca'], ['modelo', 'modelo'],
  ['anio', 'anio'], ['color', 'color'], ['propietario', 'propietario'], ['choferNombre', 'chofer_nombre'],
  ['choferCi', 'chofer_ci'], ['choferTelefono', 'chofer_telefono'], ['choferLicencia', 'chofer_licencia'],
  ['asientos', 'asientos'], ['volumenCargaL', 'volumen_carga_l'], ['cargaMaxKg', 'carga_max_kg'],
  ['cargaLargoCm', 'carga_largo_cm'], ['cargaAnchoCm', 'carga_ancho_cm'], ['cargaAltoCm', 'carga_alto_cm'],
  ['capacidadMaletas', 'capacidad_maletas'], ['cdlId', 'cdl_id'], ['estado', 'estado'],
  ['observaciones', 'observaciones'],
];

/** Medidas que un vehículo hereda de su modelo si no se envían. */
const HEREDADAS: Array<[keyof GuardarVehiculoDto, string]> = [
  ['tipo', 'tipo'], ['marca', 'marca'], ['modelo', 'modelo'], ['asientos', 'asientos'],
  ['volumenCargaL', 'volumen_carga_l'], ['cargaMaxKg', 'carga_max_kg'],
  ['cargaLargoCm', 'carga_largo_cm'], ['cargaAnchoCm', 'carga_ancho_cm'], ['cargaAltoCm', 'carga_alto_cm'],
];

const normalizar = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * UGLE: catálogo de modelos y parque vehicular que transporta maletas y
 * notarios. Cada vehículo expone su capacidad estimada de maletas.
 */
@Injectable()
export class UgleService implements OnModuleInit {
  private readonly log = new Logger(UgleService.name);

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(ESQUEMA_UGLE);
      this.log.log('Esquema UGLE verificado');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar el esquema UGLE: ${e?.message}`);
    }
  }

  // ----------------------------------------------------------- modelos

  async modelos() {
    const r = await this.db.pool.query(
      `SELECT m.*, (SELECT count(*)::int FROM vehiculos v WHERE v.modelo_id = m.id) AS vehiculos
       FROM vehiculo_modelos m ORDER BY m.tipo, m.marca, m.modelo`,
    );
    const cfg = await this.config();
    return r.rows.map((m) => ({ ...m, capacidad: capacidadMaletas(m, cfg) }));
  }

  async crearModelo(dto: GuardarModeloDto) {
    for (const k of ['marca', 'modelo', 'tipo', 'volumenCargaL', 'asientos'] as const) {
      if (dto[k] === undefined || dto[k] === null) throw new BadRequestException(`Falta ${k}`);
    }
    const cols = MODELO_A_COLUMNA.filter(([k]) => dto[k] !== undefined);
    try {
      const r = await this.db.pool.query(
        `INSERT INTO vehiculo_modelos (${cols.map(([, c]) => c).join(', ')})
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
        cols.map(([k]) => dto[k]),
      );
      return r.rows[0];
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Ese modelo ya existe en el catálogo');
      throw e;
    }
  }

  async actualizarModelo(id: number, dto: GuardarModeloDto) {
    const cols = MODELO_A_COLUMNA.filter(([k]) => dto[k] !== undefined);
    if (!cols.length) throw new BadRequestException('No hay cambios que guardar');
    try {
      const r = await this.db.pool.query(
        `UPDATE vehiculo_modelos SET ${cols.map(([, c], i) => `${c} = $${i + 2}`).join(', ')},
           actualizado_en = now()
         WHERE id = $1 RETURNING *`,
        [id, ...cols.map(([k]) => dto[k])],
      );
      if (!r.rowCount) throw new NotFoundException('Modelo no encontrado');
      return r.rows[0];
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Ya existe otro modelo con esa marca y nombre');
      throw e;
    }
  }

  // ----------------------------------------------------------- vehículos

  async listar(f: FiltrosVehiculos) {
    const where: string[] = [];
    const vals: unknown[] = [];
    const p = (v: unknown) => {
      vals.push(v);
      return `$${vals.length}`;
    };
    if (f.q?.trim()) {
      const like = p(`%${f.q.trim()}%`);
      where.push(`(v.placa ILIKE ${like} OR v.marca ILIKE ${like} OR v.modelo ILIKE ${like}
        OR v.chofer_nombre ILIKE ${like} OR v.chofer_ci ILIKE ${like} OR v.propietario ILIKE ${like})`);
    }
    if (f.tipo) where.push(`v.tipo = ${p(f.tipo)}`);
    if (f.estado) where.push(`v.estado = ${p(f.estado)}`);
    else where.push(`v.estado <> 'fuera_de_servicio'`);
    const filtro = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const n = vals.length;
    const limit = Math.min(Math.max(Number(f.limit) || 50, 1), 200);
    const page = Math.max(Number(f.page) || 1, 1);
    const [filas, total, cfg] = await Promise.all([
      this.db.pool.query(
        `SELECT v.*, c.codigo AS cdl_codigo, c.nombre AS cdl_nombre, m.verificado AS modelo_verificado
         FROM vehiculos v
         LEFT JOIN recintos c ON c.id = v.cdl_id
         LEFT JOIN vehiculo_modelos m ON m.id = v.modelo_id
         ${filtro}
         ORDER BY v.creado_en DESC
         LIMIT ${p(limit)} OFFSET ${p((page - 1) * limit)}`,
        vals,
      ),
      this.db.pool.query(`SELECT count(*)::int AS total FROM vehiculos v ${filtro}`, vals.slice(0, n)),
      this.config(),
    ]);
    return {
      items: filas.rows.map((v) => ({ ...v, capacidad: capacidadMaletas(v, cfg) })),
      total: total.rows[0].total,
      page,
      limit,
    };
  }

  async resumen() {
    const [r, cfg] = await Promise.all([
      this.db.pool.query(
        `SELECT tipo, asientos, volumen_carga_l, carga_max_kg, carga_largo_cm, carga_ancho_cm,
                carga_alto_cm, capacidad_maletas, estado
         FROM vehiculos WHERE estado <> 'fuera_de_servicio'`,
      ),
      this.config(),
    ]);
    const porTipo: Record<string, number> = {};
    const porEstado: Record<string, number> = {};
    let asientos = 0;
    let maletas = 0;
    for (const v of r.rows) {
      porTipo[v.tipo] = (porTipo[v.tipo] ?? 0) + 1;
      porEstado[v.estado] = (porEstado[v.estado] ?? 0) + 1;
      asientos += Number(v.asientos);
      maletas += capacidadMaletas(v, cfg).maletas;
    }
    return { total: r.rowCount, porTipo, porEstado, asientos, capacidadMaletas: maletas, config: cfg };
  }

  async obtener(id: number) {
    const [r, cfg] = await Promise.all([
      this.db.pool.query(
        `SELECT v.*, c.codigo AS cdl_codigo, c.nombre AS cdl_nombre
         FROM vehiculos v LEFT JOIN recintos c ON c.id = v.cdl_id WHERE v.id = $1`,
        [id],
      ),
      this.config(),
    ]);
    if (!r.rows[0]) throw new NotFoundException('Vehículo no encontrado');
    return { ...r.rows[0], capacidad: capacidadMaletas(r.rows[0], cfg) };
  }

  async crear(dto: GuardarVehiculoDto, actor: string) {
    if (!dto.placa) throw new BadRequestException('Falta la placa');
    const datos = await this.completarConModelo(dto);
    for (const k of ['tipo', 'marca', 'modelo', 'asientos', 'volumenCargaL'] as const) {
      if (datos[k] === undefined || datos[k] === null) {
        throw new BadRequestException(`Falta ${k}: elija un modelo del catálogo o complete los datos`);
      }
    }
    if (datos.cdlId) await this.validarCdl(datos.cdlId);
    const cols = VEHICULO_A_COLUMNA.filter(([k]) => datos[k] !== undefined);
    try {
      const r = await this.db.pool.query(
        `INSERT INTO vehiculos (${cols.map(([, c]) => c).join(', ')}, creado_por)
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}) RETURNING id`,
        [...cols.map(([k]) => datos[k]), actor],
      );
      return this.obtener(Number(r.rows[0].id));
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException(`La placa ${dto.placa} ya está registrada`);
      throw e;
    }
  }

  async actualizar(id: number, dto: GuardarVehiculoDto) {
    // Al cambiar de modelo, las medidas no enviadas se toman del nuevo modelo.
    const datos = dto.modeloId ? await this.completarConModelo(dto) : dto;
    if (datos.cdlId) await this.validarCdl(datos.cdlId);
    const cols = VEHICULO_A_COLUMNA.filter(([k]) => datos[k] !== undefined);
    if (!cols.length) throw new BadRequestException('No hay cambios que guardar');
    try {
      const r = await this.db.pool.query(
        `UPDATE vehiculos SET ${cols.map(([, c], i) => `${c} = $${i + 2}`).join(', ')},
           actualizado_en = now()
         WHERE id = $1 RETURNING id`,
        [id, ...cols.map(([k]) => datos[k])],
      );
      if (!r.rowCount) throw new NotFoundException('Vehículo no encontrado');
    } catch (e: any) {
      if (e?.code === '23505') throw new ConflictException('Esa placa ya está registrada');
      throw e;
    }
    return this.obtener(id);
  }

  /** Baja lógica: el vehículo queda fuera de servicio (no entra al ruteo). */
  async darDeBaja(id: number) {
    const r = await this.db.pool.query(
      `UPDATE vehiculos SET estado = 'fuera_de_servicio', actualizado_en = now()
       WHERE id = $1 RETURNING id`,
      [id],
    );
    if (!r.rowCount) throw new NotFoundException('Vehículo no encontrado');
    return this.obtener(id);
  }

  /**
   * Importación masiva. Columnas: placa, modelo (texto "marca modelo" del
   * catálogo), anio, color, propietario, chofer, chofer_ci, telefono,
   * licencia, cdl (código), capacidad_maletas.
   */
  async importar(dto: ImportarVehiculosDto, actor: string) {
    const catalogo = (await this.db.pool.query('SELECT id, marca, modelo FROM vehiculo_modelos')).rows.map(
      (m) => ({ id: Number(m.id), texto: normalizar(`${m.marca} ${m.modelo}`), solo: normalizar(m.modelo) }),
    );
    const cdls = new Map<string, number>(
      (await this.db.pool.query(`SELECT id, upper(codigo) AS codigo FROM recintos WHERE tipo = 'cdl'`)).rows.map(
        (c) => [c.codigo, Number(c.id)],
      ),
    );
    const inicio = dto.filaInicial ?? 1;
    const errores: Array<{ fila: number; placa?: string; mensaje: string }> = [];
    let creados = 0;

    for (const [k, cruda] of dto.filas.entries()) {
      const fila = inicio + k;
      const texto = (c: string) => {
        const v = cruda[c];
        return v === undefined || v === null || String(v).trim() === '' ? undefined : String(v).trim();
      };
      const placa = texto('placa');
      const buscado = normalizar(texto('modelo') ?? '');
      const candidatos = buscado
        ? catalogo.filter((m) => m.texto === buscado || m.solo === buscado || buscado.split(' ').every((t) => m.texto.includes(t)))
        : [];
      if (!buscado || candidatos.length !== 1) {
        errores.push({
          fila,
          placa,
          mensaje: !buscado
            ? 'Falta el modelo'
            : candidatos.length
              ? `Modelo ambiguo: coincide con ${candidatos.length} del catálogo`
              : `El modelo "${texto('modelo')}" no está en el catálogo`,
        });
        continue;
      }
      const cdl = texto('cdl');
      if (cdl && !cdls.has(cdl.toUpperCase())) {
        errores.push({ fila, placa, mensaje: `CDL ${cdl} no encontrado` });
        continue;
      }
      const datos = plainToInstance(GuardarVehiculoDto, {
        placa,
        modeloId: candidatos[0].id,
        anio: texto('anio'),
        color: texto('color'),
        propietario: texto('propietario'),
        choferNombre: texto('chofer'),
        choferCi: texto('chofer_ci'),
        choferTelefono: texto('telefono'),
        choferLicencia: texto('licencia'),
        capacidadMaletas: texto('capacidad_maletas'),
        cdlId: cdl ? cdls.get(cdl.toUpperCase()) : undefined,
      });
      const fallos = await validate(datos, { whitelist: true });
      if (!placa || fallos.length) {
        errores.push({
          fila,
          placa,
          mensaje: !placa ? 'Falta la placa' : fallos.flatMap((f) => Object.values(f.constraints ?? {})).join('; '),
        });
        continue;
      }
      try {
        await this.crear(datos, actor);
        creados++;
      } catch (e: any) {
        errores.push({ fila, placa, mensaje: e?.response?.message ?? e?.message ?? 'Error al guardar' });
      }
    }
    this.log.log(`Importación de vehículos por ${actor}: ${creados} nuevos, ${errores.length} con error`);
    return { creados, errores };
  }

  // ----------------------------------------------------------- apoyo

  private async completarConModelo(dto: GuardarVehiculoDto): Promise<GuardarVehiculoDto> {
    if (!dto.modeloId) return dto;
    const r = await this.db.pool.query('SELECT * FROM vehiculo_modelos WHERE id = $1', [dto.modeloId]);
    const m = r.rows[0];
    if (!m) throw new BadRequestException(`El modelo ${dto.modeloId} no existe`);
    const datos: any = { ...dto };
    for (const [k, c] of HEREDADAS) if (datos[k] === undefined || datos[k] === null) datos[k] = m[c];
    return datos;
  }

  private async validarCdl(id: number) {
    const r = await this.db.pool.query(`SELECT 1 FROM recintos WHERE id = $1 AND tipo = 'cdl'`, [id]);
    if (!r.rowCount) throw new BadRequestException(`El CDL ${id} no existe`);
  }

  private async config(): Promise<ConfigCarga> {
    const r = await this.db.pool.query(
      `SELECT clave, valor FROM config_logistica WHERE clave IN
         ('maleta_largo_cm', 'maleta_ancho_cm', 'maleta_alto_cm', 'maleta_peso_kg',
          'aprovechamiento_carga', 'peso_persona_kg')`,
    );
    const v = Object.fromEntries(r.rows.map((x) => [x.clave, Number(x.valor)]));
    return {
      maleta: [v.maleta_largo_cm ?? 60, v.maleta_ancho_cm ?? 45, v.maleta_alto_cm ?? 35],
      pesoMaletaKg: v.maleta_peso_kg ?? 10,
      aprovechamiento: v.aprovechamiento_carga ?? 0.85,
      pesoPersonaKg: v.peso_persona_kg ?? 75,
    };
  }
}
