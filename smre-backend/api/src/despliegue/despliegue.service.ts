import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { GpsGateway } from '../gps/gps.gateway';
import { RADIO_GEOCERCA_M } from '../maletas/maletas.service';
import { IniciarViajeDto } from './dto/despliegue.dto';
import { ESQUEMA_DESPLIEGUE } from './esquema-despliegue';
import { km, kmARecorrido, mediana, Punto } from './geo';

type Umbrales = { separacionKm: number; fueraDeRutaKm: number; sinSenalMin: number };

export type PosicionNotario = {
  choferId: string;
  notarioId: string | null;
  nombre: string | null;
  ci: string | null;
  estado: string | null;
  provincia: string | null;
  circunscripcion: number | null;
  recinto: string | null;
  rutaId: string | null;
  placa: string | null;
  vehiculo: string | null;
  lat: number;
  lon: number;
  velocidadKmh: number;
  bateria: number | null;
  ts: string;
  maletas: number;
  maletasEnCamino: number;
  /** Va todavía en el vehículo (sus maletas siguen en camino). */
  enViaje: boolean;
  sinSenal: boolean;
  separado: boolean;
  fueraDeRuta: boolean;
  distanciaGrupoKm: number | null;
  distanciaRutaKm: number | null;
};

/**
 * Día de despliegue: el notario escanea sus maletas en el CDL, inicia el
 * recorrido y el centro de monitoreo lo sigue en vivo junto a su vehículo.
 */
@Injectable()
export class DespliegueService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(DespliegueService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: GpsGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.pool.query(ESQUEMA_DESPLIEGUE);
      this.log.log('Esquema de despliegue verificado');
    } catch (e: any) {
      this.log.warn(`No se pudo preparar el esquema de despliegue: ${e?.message}`);
    }
    // Revisión periódica: separados del vehículo y fuera de ruta.
    this.timer = setInterval(() => {
      this.revisarAlertas().catch((e) => this.log.error(`Error revisando alertas del despliegue: ${e}`));
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ----------------------------------------------------------- app del notario

  /**
   * Lo que el notario ve el día del despliegue: su vehículo, su ruta y las
   * maletas del vehículo. El vehículo lleva tantas maletas como mesas suman
   * sus notarios; cualquiera de ellos las escanea al subirlas al bus. Cada
   * notario se hace cargo de las suyas recién al bajarlas en su recinto.
   */
  async miViaje(choferId: string) {
    const notario = await this.notario(choferId);
    const [ruta, cupoQ, maletas, mias, propias] = await Promise.all([
      notario.ruta_id ? this.ruta(notario.ruta_id, notario.recinto_id) : Promise.resolve(null),
      this.db.pool.query(
        `SELECT count(*)::int AS n FROM mesas m JOIN notarios n ON n.id = m.notario_id
         WHERE n.ruta_id = $1 AND n.estado <> 'baja'`,
        [notario.ruta_id],
      ),
      this.db.pool.query(
        `SELECT mt.codigo_qr AS codigo, mt.estado
         FROM maletas mt
         WHERE mt.ruta_id = $1 AND mt.estado NOT IN ('registrada', 'en_custodia')
         ORDER BY (SELECT min(e.creado_en) FROM maleta_eventos e
                   WHERE e.maleta_id = mt.id AND e.tipo = 'en_camino') NULLS LAST, mt.codigo_qr`,
        [notario.ruta_id],
      ),
      this.db.pool.query(
        `SELECT (SELECT count(*)::int FROM mesas WHERE notario_id = $1) AS cupo,
                (SELECT count(*)::int FROM maletas WHERE notario_id = $1 AND estado <> 'registrada') AS entregadas`,
        [notario.id],
      ),
      // Las que este notario ya recibió en su recinto (y su retorno), en el orden en que llegaron.
      this.db.pool.query(
        `SELECT mt.codigo_qr AS codigo, mt.estado
         FROM maletas mt
         WHERE mt.notario_id = $1 AND mt.estado IN ('en_recinto', 'en_retorno', 'en_cdl')
         ORDER BY (SELECT min(e.creado_en) FROM maleta_eventos e
                   WHERE e.maleta_id = mt.id AND e.tipo = 'llegada_recinto') NULLS LAST, mt.codigo_qr`,
        [notario.id],
      ),
    ]);
    const cupo: number = notario.ruta_id ? cupoQ.rows[0].n : 0;
    const recibidas = maletas.rows;
    const faltan = Math.max(0, cupo - recibidas.length);
    // "mesa" es solo el número de orden (1, 2, 3…) para la lista de la app.
    const lista = [
      ...recibidas.map((m, i) => ({ mesa: i + 1, codigo: m.codigo, estado: m.estado })),
      ...Array.from({ length: faltan }, (_, i) => ({ mesa: recibidas.length + i + 1, codigo: null, estado: null })),
    ];
    const enCustodia = recibidas.filter((m) => m.estado === 'en_camino').length;
    const puedeIniciar = !!ruta && cupo > 0 && faltan === 0 && !notario.viaje_iniciado_en;
    return {
      notario: {
        id: notario.id,
        nombre: `${notario.nombres} ${notario.apellidos}`.trim(),
        estado: notario.estado,
        recinto: notario.recinto_nombre,
        viajeIniciadoEn: notario.viaje_iniciado_en,
      },
      ruta,
      maletas: lista,
      /** Maletas de este notario: las que ya recibió y, en blanco, las que le faltan. */
      misMaletas: [
        ...propias.rows.map((m) => ({ codigo: m.codigo, estado: m.estado })),
        ...Array.from({ length: Math.max(0, mias.rows[0].cupo - propias.rows.length) }, () => ({ codigo: null, estado: null })),
      ],
      resumen: {
        total: cupo,
        sinRegistrar: 0,
        porEscanear: faltan,
        enCustodia,
        enCamino: enCustodia,
        entregadas: recibidas.filter((m) => ['en_recinto', 'en_retorno', 'en_cdl'].includes(m.estado)).length,
        miCupo: mias.rows[0].cupo,
        misEntregadas: mias.rows[0].entregadas,
      },
      puedeIniciar,
      motivo: !ruta
        ? 'Todavía no tiene vehículo asignado.'
        : !cupo
          ? 'No tiene maletas asignadas.'
          : faltan
            ? `Faltan subir al vehículo ${faltan === 1 ? '1 maleta' : `${faltan} maletas`} (van ${recibidas.length} de ${cupo}).`
            : notario.viaje_iniciado_en
              ? 'El recorrido ya está iniciado.'
              : null,
    };
  }

  /**
   * Inicia el recorrido: exige estar en el CDL con TODAS las maletas del
   * vehículo a bordo (ya quedaron "en camino" al escanearlas al subir). Pasa
   * al notario a "activo" y a la ruta y el vehículo a "en curso".
   */
  async iniciar(choferId: string, dto: IniciarViajeDto) {
    const viaje = await this.miViaje(choferId);
    if (!viaje.puedeIniciar) {
      throw new ConflictException(viaje.motivo ?? 'No puede iniciar el recorrido todavía.');
    }
    const cdl = viaje.ruta!.cdl;
    const distanciaM = Math.round(km(dto, cdl) * 1000);
    if (distanciaM > RADIO_GEOCERCA_M) {
      throw new BadRequestException(
        `Está a ${distanciaM} m del CDL. El recorrido se inicia en el CDL (a menos de ${RADIO_GEOCERCA_M} m).`,
      );
    }
    const notarioId = viaje.notario.id;
    const actor = `notario:${viaje.notario.nombre}`;
    const c = await this.db.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(
        `UPDATE notarios SET estado = 'activo', viaje_iniciado_en = now(), actualizado_en = now() WHERE id = $1`,
        [notarioId],
      );
      await c.query(`UPDATE rutas SET estado = 'en_curso', actualizada_en = now() WHERE id = $1 AND estado = 'planificada'`, [viaje.ruta!.id]);
      await c.query(`UPDATE vehiculos SET estado = 'en_ruta', actualizado_en = now() WHERE ruta_id = $1 AND estado = 'asignado'`, [viaje.ruta!.id]);
      await c.query('COMMIT');
      this.log.log(`Recorrido iniciado: ${viaje.notario.nombre} (${actor}) con ${viaje.resumen.enCamino} maletas en el vehículo`);
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
    return this.miViaje(choferId);
  }

  // ----------------------------------------------------------- panel en vivo

  async posiciones() {
    const u = await this.umbrales();
    const r = await this.db.pool.query(
      `WITH cupo AS (
         SELECT notario_id, count(*)::int AS maletas
         FROM mesas WHERE notario_id IS NOT NULL GROUP BY notario_id
       ), camino AS (
         SELECT ruta_id, count(*)::int AS en_camino
         FROM maletas WHERE estado = 'en_camino' AND ruta_id IS NOT NULL GROUP BY ruta_id
       )
       SELECT p.chofer_id, p.latitud, p.longitud, p.velocidad_kmh, p.bateria_pct, p.ts_evento,
              n.id AS notario_id, n.nombres || ' ' || n.apellidos AS nombre, n.ci, n.estado,
              n.provincia, n.circunscripcion, rc.nombre AS recinto, n.ruta_id,
              v.placa, v.marca || ' ' || v.modelo AS vehiculo,
              COALESCE(cu.maletas, 0) AS maletas, COALESCE(ca.en_camino, 0) AS en_camino
       FROM posiciones_actuales p
       LEFT JOIN notarios n ON n.id = p.notario_id
       LEFT JOIN recintos rc ON rc.id = n.recinto_id
       LEFT JOIN rutas ru ON ru.id = n.ruta_id
       LEFT JOIN vehiculos v ON v.id = ru.vehiculo_id
       LEFT JOIN cupo cu ON cu.notario_id = n.id
       LEFT JOIN camino ca ON ca.ruta_id = n.ruta_id
       WHERE p.ts_evento > now() - interval '24 hours'`,
    );
    const ahora = Date.now();
    const notarios: PosicionNotario[] = r.rows.map((x) => ({
      choferId: x.chofer_id,
      notarioId: x.notario_id,
      nombre: x.nombre,
      ci: x.ci,
      estado: x.estado,
      provincia: x.provincia,
      circunscripcion: x.circunscripcion,
      recinto: x.recinto,
      rutaId: x.ruta_id,
      placa: x.placa,
      vehiculo: x.vehiculo,
      lat: x.latitud,
      lon: x.longitud,
      velocidadKmh: Math.round(Number(x.velocidad_kmh ?? 0)),
      bateria: x.bateria_pct,
      ts: x.ts_evento,
      maletas: x.maletas,
      maletasEnCamino: x.en_camino,
      enViaje: x.en_camino > 0,
      sinSenal: ahora - new Date(x.ts_evento).getTime() > u.sinSenalMin * 60_000,
      separado: false,
      fueraDeRuta: false,
      distanciaGrupoKm: null,
      distanciaRutaKm: null,
    }));

    // Recorridos (CDL → paradas) de las rutas con notarios en viaje.
    const rutaIds = [...new Set(notarios.filter((n) => n.enViaje && n.rutaId).map((n) => n.rutaId!))];
    const recorridos = new Map<string, Punto[]>();
    if (rutaIds.length) {
      const g = await this.db.pool.query(
        `SELECT r.id, r.origen_lat, r.origen_lon,
                COALESCE(json_agg(json_build_array(rc.latitud, rc.longitud) ORDER BY p.orden)
                         FILTER (WHERE rc.id IS NOT NULL), '[]') AS paradas
         FROM rutas r
         LEFT JOIN ruta_paradas p ON p.ruta_id = r.id
         LEFT JOIN recintos rc ON rc.id = p.recinto_id
         WHERE r.id = ANY($1::uuid[]) GROUP BY r.id`,
        [rutaIds],
      );
      for (const x of g.rows) {
        const origen = { lat: x.origen_lat, lon: x.origen_lon };
        recorridos.set(x.id, [origen, ...x.paradas.map((p: number[]) => ({ lat: p[0], lon: p[1] })), origen]);
      }
    }

    // Separados: lejos de la mediana de los compañeros que siguen en el vehículo.
    const grupos = new Map<string, PosicionNotario[]>();
    for (const n of notarios) {
      if (!n.enViaje || n.sinSenal || !n.rutaId) continue;
      grupos.set(n.rutaId, [...(grupos.get(n.rutaId) ?? []), n]);
      const recorrido = recorridos.get(n.rutaId);
      if (recorrido) {
        n.distanciaRutaKm = Math.round(kmARecorrido(n, recorrido) * 10) / 10;
        n.fueraDeRuta = n.distanciaRutaKm > u.fueraDeRutaKm;
      }
    }
    const vehiculos: Array<Record<string, unknown>> = [];
    for (const [rutaId, grupo] of grupos) {
      const centro = mediana(grupo);
      if (grupo.length === 2) {
        // Con dos no hay mayoría: si se alejaron entre sí, el separado es el
        // que está más lejos del recorrido planificado.
        const [a, b] = grupo;
        const d = Math.round(km(a, b) * 10) / 10;
        if (d > u.separacionKm) {
          const lejos = (a.distanciaRutaKm ?? 0) >= (b.distanciaRutaKm ?? 0) ? a : b;
          lejos.separado = true;
          lejos.distanciaGrupoKm = d;
        }
      } else if (grupo.length > 2) {
        for (const n of grupo) {
          n.distanciaGrupoKm = Math.round(km(n, centro) * 10) / 10;
          n.separado = n.distanciaGrupoKm > u.separacionKm;
        }
      }
      const juntos = grupo.filter((n) => !n.separado);
      const pos = juntos.length ? mediana(juntos) : centro;
      vehiculos.push({
        rutaId,
        placa: grupo[0].placa,
        vehiculo: grupo[0].vehiculo,
        lat: pos.lat,
        lon: pos.lon,
        notarios: grupo.length,
        maletas: grupo.reduce((t, n) => t + n.maletasEnCamino, 0),
        velocidadKmh: Math.max(...grupo.map((n) => n.velocidadKmh)),
        alertas: grupo.filter((n) => n.separado || n.fueraDeRuta).length,
      });
    }

    const maletas = await this.db.pool.query(`SELECT estado, count(*)::int AS n FROM maletas GROUP BY estado`);
    return {
      umbrales: u,
      resumen: {
        conPosicion: notarios.length,
        enViaje: notarios.filter((n) => n.enViaje).length,
        sinSenal: notarios.filter((n) => n.sinSenal).length,
        separados: notarios.filter((n) => n.separado).length,
        fueraDeRuta: notarios.filter((n) => n.fueraDeRuta).length,
        vehiculosEnRuta: vehiculos.length,
        maletas: Object.fromEntries(maletas.rows.map((x) => [x.estado, x.n])),
      },
      notarios,
      vehiculos,
    };
  }

  /**
   * Motor de alertas del despliegue (cada minuto): abre una alerta por
   * notario separado o fuera de ruta y cierra las que ya no aplican.
   */
  async revisarAlertas() {
    const { notarios } = await this.posiciones();
    const reglas: Array<{ tipo: string; severidad: string; aplica: (n: PosicionNotario) => boolean; mensaje: (n: PosicionNotario) => string }> = [
      {
        tipo: 'separado_del_vehiculo',
        severidad: 'alta',
        aplica: (n) => n.separado,
        mensaje: (n) => `${n.nombre} está a ${n.distanciaGrupoKm} km de los demás notarios de ${n.placa ?? 'su vehículo'} y aún lleva ${n.maletasEnCamino} maletas.`,
      },
      {
        tipo: 'fuera_de_ruta',
        severidad: 'media',
        aplica: (n) => n.fueraDeRuta,
        mensaje: (n) => `${n.nombre} (${n.placa ?? 'sin vehículo'}) está a ${n.distanciaRutaKm} km del recorrido planificado.`,
      },
    ];
    for (const regla of reglas) {
      const activos = notarios.filter(regla.aplica);
      for (const n of activos) {
        const r = await this.db.pool.query(
          `INSERT INTO alertas (tipo, severidad, chofer_id, ruta_id, mensaje, metadata)
           SELECT $1, $2, $3::uuid, $4::uuid, $5, $6::jsonb
           WHERE NOT EXISTS (SELECT 1 FROM alertas WHERE chofer_id = $3::uuid AND tipo = $1 AND estado = 'abierta')
           RETURNING *`,
          [regla.tipo, regla.severidad, n.choferId, n.rutaId, regla.mensaje(n),
            JSON.stringify({ notarioId: n.notarioId, placa: n.placa, lat: n.lat, lon: n.lon, distanciaGrupoKm: n.distanciaGrupoKm, distanciaRutaKm: n.distanciaRutaKm })],
        );
        if (r.rows[0]) this.gateway.broadcastAlerta(r.rows[0]);
      }
      await this.db.pool.query(
        `UPDATE alertas SET estado = 'cerrada', resuelta_en = now()
         WHERE tipo = $1 AND estado = 'abierta' AND NOT (chofer_id = ANY($2::uuid[]))`,
        [regla.tipo, activos.map((n) => n.choferId)],
      );
    }
  }

  // ----------------------------------------------------------- rutas por zona

  async rutasMapa(f: { ruta?: string; circunscripcion?: number; provincia?: string; municipio?: string; todas?: boolean }) {
    // Zonas (circunscripción → provincia → municipio) con al menos una ruta activa.
    const zonas = await this.db.pool.query(
      `SELECT DISTINCT rc.circunscripcion, rc.provincia, rc.municipio
       FROM rutas r
       JOIN ruta_paradas p ON p.ruta_id = r.id
       JOIN recintos rc ON rc.id = p.recinto_id
       WHERE r.estado IN ('planificada', 'en_curso') AND r.vehiculo_id IS NOT NULL
       ORDER BY 1, 2, 3`,
    );
    const hayFiltro = !!f.todas || !!f.ruta || f.circunscripcion !== undefined || !!f.provincia || !!f.municipio;
    if (!hayFiltro || (f.circunscripcion !== undefined && !Number.isFinite(f.circunscripcion))) {
      return { zonas: zonas.rows, rutas: [] };
    }

    // Una ruta entra si alguna de sus paradas está en la zona elegida.
    const r = await this.db.pool.query(
      `SELECT r.id, r.codigo, r.estado, v.placa, v.marca || ' ' || v.modelo AS vehiculo,
              ST_AsGeoJSON(ST_Simplify(r.geometria::geometry, 0.00002), 5) AS geojson,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'orden', p.orden, 'recintoId', p.recinto_id, 'codigo', rc.codigo, 'nombre', rc.nombre,
                  'latitud', rc.latitud, 'longitud', rc.longitud, 'estado', p.estado,
                  'circunscripcion', rc.circunscripcion, 'provincia', rc.provincia, 'municipio', rc.municipio
                ) ORDER BY p.orden)
                FROM ruta_paradas p JOIN recintos rc ON rc.id = p.recinto_id WHERE p.ruta_id = r.id
              ), '[]'::json) AS paradas,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'choferId', n.chofer_id, 'nombre', n.nombres || ' ' || n.apellidos, 'recinto', nr.nombre
                ) ORDER BY n.apellidos)
                FROM notarios n LEFT JOIN recintos nr ON nr.id = n.recinto_id
                WHERE n.ruta_id = r.id AND n.estado <> 'baja'
              ), '[]'::json) AS notarios
       FROM rutas r
       LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
       WHERE (($4::uuid IS NOT NULL AND r.id = $4) OR ($4::uuid IS NULL
         AND r.estado IN ('planificada', 'en_curso') AND r.vehiculo_id IS NOT NULL))
         AND EXISTS (
           SELECT 1 FROM ruta_paradas p JOIN recintos rc ON rc.id = p.recinto_id
           WHERE p.ruta_id = r.id
             AND ($1::int IS NULL OR rc.circunscripcion = $1)
             AND ($2::text IS NULL OR rc.provincia = $2)
             AND ($3::text IS NULL OR rc.municipio = $3))
       ORDER BY v.placa
       LIMIT 400`,
      [f.circunscripcion ?? null, f.provincia ?? null, f.municipio ?? null, f.ruta ?? null],
    );
    return {
      zonas: zonas.rows,
      rutas: r.rows.map((x) => {
        const g = x.geojson ? JSON.parse(x.geojson) : null;
        return {
          id: x.id,
          codigo: x.codigo,
          estado: x.estado,
          placa: x.placa,
          vehiculo: x.vehiculo,
          geometria: Array.isArray(g?.coordinates) ? g.coordinates.map((c: number[]) => [c[1], c[0]]) : [],
          paradas: (x.paradas ?? []).map((p: any) => ({
            ...p,
            latitud: Number(p.latitud),
            longitud: Number(p.longitud),
          })),
          notarios: (x.notarios ?? []).filter((n: any) => n.choferId),
        };
      }),
    };
  }

  // ----------------------------------------------------------- apoyo

  private async notario(choferId: string) {
    const r = await this.db.pool.query(
      `SELECT n.*, rc.nombre AS recinto_nombre FROM notarios n
       LEFT JOIN recintos rc ON rc.id = n.recinto_id
       WHERE n.chofer_id = $1 AND n.estado <> 'baja'`,
      [choferId],
    );
    if (!r.rows[0]) {
      throw new ForbiddenException('Este teléfono no está vinculado a un notario. Comuníquese con el administrador.');
    }
    return r.rows[0];
  }

  private async ruta(rutaId: string, recintoId: number | null) {
    const r = await this.db.pool.query(
      `SELECT r.id, r.codigo, r.estado, r.distancia_km, r.duracion_min, r.salida_programada,
              v.placa, v.marca || ' ' || v.modelo AS vehiculo, v.color, v.chofer_nombre, v.chofer_telefono,
              c.id AS cdl_id, c.nombre AS cdl_nombre, c.latitud AS cdl_lat, c.longitud AS cdl_lon
       FROM rutas r
       LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
       LEFT JOIN recintos c ON c.id = r.cdl_id
       WHERE r.id = $1`,
      [rutaId],
    );
    const x = r.rows[0];
    if (!x) return null;
    const paradas = await this.db.pool.query(
      `SELECT p.orden, p.recinto_id, rc.nombre, rc.municipio, rc.latitud, rc.longitud,
              p.notarios, p.maletas, p.eta_minutos
       FROM ruta_paradas p JOIN recintos rc ON rc.id = p.recinto_id
       WHERE p.ruta_id = $1 ORDER BY p.orden`,
      [rutaId],
    );
    return {
      id: x.id,
      codigo: x.codigo,
      estado: x.estado,
      distanciaKm: x.distancia_km,
      duracionMin: x.duracion_min,
      salidaProgramada: x.salida_programada,
      vehiculo: { placa: x.placa, descripcion: x.vehiculo, color: x.color, chofer: x.chofer_nombre, telefono: x.chofer_telefono },
      cdl: { id: x.cdl_id, nombre: x.cdl_nombre, lat: x.cdl_lat, lon: x.cdl_lon },
      paradas: paradas.rows.map((p) => ({
        orden: p.orden,
        recinto: p.nombre,
        municipio: p.municipio,
        lat: p.latitud,
        lon: p.longitud,
        notarios: p.notarios,
        maletas: p.maletas,
        etaMinutos: p.eta_minutos,
        esMiParada: Number(p.recinto_id) === Number(recintoId),
      })),
    };
  }

  private async umbrales(): Promise<Umbrales> {
    const r = await this.db.pool.query(
      `SELECT clave, valor FROM config_logistica WHERE clave IN ('separacion_max_km', 'fuera_de_ruta_km', 'sin_senal_min')`,
    );
    const v = Object.fromEntries(r.rows.map((x) => [x.clave, Number(x.valor)]));
    return {
      separacionKm: v.separacion_max_km ?? 3,
      fueraDeRutaKm: v.fuera_de_ruta_km ?? 5,
      sinSenalMin: v.sin_senal_min ?? 5,
    };
  }
}
