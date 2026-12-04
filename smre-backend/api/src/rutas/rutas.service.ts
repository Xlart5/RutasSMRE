import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PlanificarRutaDto } from './dto/planificar-ruta.dto';

type Punto = { lat: number; lon: number };

type Recinto = {
  id: number;
  codigo: string;
  nombre: string;
  direccion?: string;
  latitud: number;
  longitud: number;
};

type Proyeccion = {
  distanciaMetros: number;
  punto: Punto;
  fraccion: number;
  distanciaAcumuladaM: number;
  largoM: number;
};

const RADIO_TIERRA_KM = 6371.0088;
const DESVIO_TOLERANCIA_M = 120;
const LLEGADA_TOLERANCIA_KM = 0.15;
const VELOCIDAD_MINIMA_KMH = 3;

function haversineKm(a: Punto, b: Punto): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

const aPunto = (r: Recinto): Punto => ({ lat: r.latitud, lon: r.longitud });

/** Proyección local (metros) para calcular distancias sobre la polilínea. */
function metricaLocal(linea: Punto[]) {
  const lat0 = linea[0]?.lat ?? 0;
  const mLat = 111320;
  const mLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
  return {
    x: (p: Punto) => p.lon * mLon,
    y: (p: Punto) => p.lat * mLat,
  };
}

/** Punto de la línea más cercano a `punto`, con su fracción 0..1. */
function proyectarEnLinea(linea: Punto[], punto: Punto): Proyeccion | null {
  if (linea.length < 2) return null;
  const { x, y } = metricaLocal(linea);
  const px = x(punto);
  const py = y(punto);

  let mejor = {
    d2: Infinity,
    punto: linea[0],
    acumM: 0,
  };
  let acum = 0;

  for (let i = 0; i < linea.length - 1; i++) {
    const a = linea[i];
    const b = linea[i + 1];
    const ax = x(a);
    const ay = y(a);
    const bx = x(b);
    const by = y(b);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const len = Math.sqrt(len2);

    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));

    const qx = ax + t * dx;
    const qy = ay + t * dy;
    const d2 = (px - qx) ** 2 + (py - qy) ** 2;

    if (d2 < mejor.d2) {
      mejor = {
        d2,
        punto: {
          lat: a.lat + t * (b.lat - a.lat),
          lon: a.lon + t * (b.lon - a.lon),
        },
        acumM: acum + t * len,
      };
    }
    acum += len;
  }

  return {
    distanciaMetros: Math.sqrt(mejor.d2),
    punto: mejor.punto,
    distanciaAcumuladaM: mejor.acumM,
    largoM: acum,
    fraccion: acum > 0 ? mejor.acumM / acum : 0,
  };
}

/** Punto interpolado a una fracción 0..1 del largo de la línea. */
function puntoEnFraccion(linea: Punto[], fraccion: number): Punto {
  if (linea.length === 0) return { lat: 0, lon: 0 };
  if (linea.length === 1) return linea[0];
  const f = Math.max(0, Math.min(1, fraccion));
  if (f === 0) return linea[0];
  if (f === 1) return linea[linea.length - 1];

  const { x, y } = metricaLocal(linea);
  const largos: number[] = [];
  let total = 0;
  for (let i = 0; i < linea.length - 1; i++) {
    const d = Math.hypot(x(linea[i + 1]) - x(linea[i]), y(linea[i + 1]) - y(linea[i]));
    largos.push(d);
    total += d;
  }
  if (total === 0) return linea[0];

  const objetivo = f * total;
  let acum = 0;
  for (let i = 0; i < largos.length; i++) {
    if (acum + largos[i] >= objetivo) {
      const t = largos[i] > 0 ? (objetivo - acum) / largos[i] : 0;
      return {
        lat: linea[i].lat + t * (linea[i + 1].lat - linea[i].lat),
        lon: linea[i].lon + t * (linea[i + 1].lon - linea[i].lon),
      };
    }
    acum += largos[i];
  }
  return linea[linea.length - 1];
}

/** Sub-polilínea entre dos fracciones, conservando los vértices intermedios. */
function recortarLinea(linea: Punto[], desde: number, hasta: number): Punto[] {
  const f0 = Math.max(0, Math.min(1, desde));
  const f1 = Math.max(f0, Math.min(1, hasta));
  if (linea.length < 2) return [...linea];

  const { x, y } = metricaLocal(linea);
  const fracciones: number[] = [0];
  let total = 0;
  const largos: number[] = [];
  for (let i = 0; i < linea.length - 1; i++) {
    const d = Math.hypot(x(linea[i + 1]) - x(linea[i]), y(linea[i + 1]) - y(linea[i]));
    largos.push(d);
    total += d;
    fracciones.push(total);
  }
  const norm = total > 0 ? fracciones.map((v) => v / total) : fracciones;

  const salida: Punto[] = [puntoEnFraccion(linea, f0)];
  for (let i = 1; i < linea.length - 1; i++) {
    if (norm[i] > f0 && norm[i] < f1) salida.push(linea[i]);
  }
  salida.push(puntoEnFraccion(linea, f1));

  return salida.filter(
    (p, i) =>
      i === 0 ||
      p.lat !== salida[i - 1].lat ||
      p.lon !== salida[i - 1].lon,
  );
}

type MuestraMco = { x: number; y: number };

/**
 * Mínimos cuadrados ordinarios (MCO) para y = β0 + β1·x.
 * Devuelve pendiente, intercepto y coeficiente de determinación R².
 */
function regresionMco(muestras: MuestraMco[]): {
  beta0: number;
  beta1: number;
  r2: number;
  n: number;
} | null {
  const n = muestras.length;
  if (n < 2) return null;

  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const m of muestras) {
    sx += m.x;
    sy += m.y;
    sxx += m.x * m.x;
    sxy += m.x * m.y;
    syy += m.y * m.y;
  }

  const den = n * sxx - sx * sx;
  if (Math.abs(den) < 1e-12) return null;

  const beta1 = (n * sxy - sx * sy) / den;
  const beta0 = (sy - beta1 * sx) / n;
  const covarianza = n * sxy - sx * sy;
  const varianza = Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy));
  const r2 = varianza > 0 ? (covarianza / varianza) ** 2 : 0;

  return { beta0, beta1, r2, n };
}

/**
 * Orden de visita por vecino más cercano + mejora 2-opt.
 * Es un TSP abierto (no regresa al origen) sobre distancias geodésicas.
 */
function ordenOptimo(origen: Punto, paradas: Recinto[]): Recinto[] {
  const restantes = [...paradas];
  const orden: Recinto[] = [];
  let actual = origen;

  while (restantes.length > 0) {
    let mejor = 0;
    let mejorD = Infinity;
    for (let i = 0; i < restantes.length; i++) {
      const d = haversineKm(actual, aPunto(restantes[i]));
      if (d < mejorD) {
        mejorD = d;
        mejor = i;
      }
    }
    const [siguiente] = restantes.splice(mejor, 1);
    orden.push(siguiente);
    actual = aPunto(siguiente);
  }

  const costo = (lista: Recinto[]): number => {
    let total = 0;
    let prev = origen;
    for (const p of lista) {
      total += haversineKm(prev, aPunto(p));
      prev = aPunto(p);
    }
    return total;
  };

  let mejora = true;
  let iteracion = 0;
  while (mejora && iteracion++ < 40) {
    mejora = false;
    for (let i = 0; i < orden.length - 1; i++) {
      for (let j = i + 1; j < orden.length; j++) {
        const prueba = [
          ...orden.slice(0, i),
          ...orden.slice(i, j + 1).reverse(),
          ...orden.slice(j + 1),
        ];
        if (costo(prueba) + 1e-9 < costo(orden)) {
          orden.splice(0, orden.length, ...prueba);
          mejora = true;
        }
      }
    }
  }

  return orden;
}

@Injectable()
export class RutasService {
  constructor(private readonly db: DatabaseService) {}

  /** Catálogo de recintos electorales disponibles para planificar. */
  async listarRecintos(): Promise<Recinto[]> {
    const r = await this.db.pool.query(
      `SELECT id, codigo, nombre, direccion, latitud, longitud
       FROM recintos
       WHERE latitud IS NOT NULL AND longitud IS NOT NULL
       ORDER BY nombre ASC`,
    );
    return r.rows.map((row) => ({
      ...row,
      id: Number(row.id),
      latitud: Number(row.latitud),
      longitud: Number(row.longitud),
    }));
  }

  /** Rutas planificadas o en curso, más recientes primero. */
  async listarActivas(): Promise<any[]> {
    const r = await this.db.pool.query(
      `SELECT r.id, r.codigo, r.nombre, r.estado, r.chofer_id,
              r.distancia_km, r.duracion_min, r.optimizada, r.creada_en,
              (SELECT count(*)::int FROM ruta_paradas p WHERE p.ruta_id = r.id)
                AS paradas,
              (SELECT count(*)::int FROM ruta_paradas p
                WHERE p.ruta_id = r.id AND p.estado = 'llegado') AS completadas
       FROM rutas r
       WHERE r.estado IN ('planificada', 'en_curso')
       ORDER BY r.creada_en DESC
       LIMIT 50`,
    );
    return r.rows.map((row) => ({
      id: row.id,
      codigo: row.codigo,
      nombre: row.nombre,
      estado: row.estado,
      choferId: row.chofer_id,
      distanciaKm: row.distancia_km === null ? null : Number(row.distancia_km),
      duracionMin: row.duracion_min === null ? null : Number(row.duracion_min),
      optimizada: row.optimizada,
      creadaEn: row.creada_en,
      paradas: Number(row.paradas),
      completadas: Number(row.completadas),
    }));
  }

  /** Ruta completa con paradas ordenadas y geometría [lat, lon]. */
  async obtenerRuta(id: string): Promise<any> {
    const r = await this.db.pool.query(
      `SELECT r.id, r.codigo, r.nombre, r.estado, r.chofer_id,
              r.distancia_km, r.duracion_min, r.optimizada, r.creada_en,
              r.origen_lat, r.origen_lon,
              ST_AsGeoJSON(r.geometria::geometry) AS geojson,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'orden', p.orden,
                  'recintoId', p.recinto_id,
                  'codigo', rec.codigo,
                  'nombre', rec.nombre,
                  'direccion', rec.direccion,
                  'latitud', rec.latitud,
                  'longitud', rec.longitud,
                  'estado', p.estado,
                  'distanciaKm', p.distancia_desde_anterior_km,
                  'etaMin', p.eta_minutos
                ) ORDER BY p.orden)
                FROM ruta_paradas p
                JOIN recintos rec ON rec.id = p.recinto_id
                WHERE p.ruta_id = r.id
              ), '[]'::json) AS paradas
       FROM rutas r
       WHERE r.id = $1`,
      [id],
    );

    const row = r.rows[0];
    if (!row) return null;

    const geojson = row.geojson ? JSON.parse(row.geojson) : null;
    const geometria: [number, number][] = Array.isArray(geojson?.coordinates)
      ? geojson.coordinates.map((c: number[]) => [c[1], c[0]])
      : [];

    return {
      id: row.id,
      codigo: row.codigo,
      nombre: row.nombre,
      estado: row.estado,
      choferId: row.chofer_id,
      distanciaKm: row.distancia_km === null ? null : Number(row.distancia_km),
      duracionMin: row.duracion_min === null ? null : Number(row.duracion_min),
      optimizada: row.optimizada,
      creadaEn: row.creada_en,
      origen:
        row.origen_lat === null || row.origen_lon === null
          ? null
          : { lat: Number(row.origen_lat), lon: Number(row.origen_lon) },
      geometria,
      paradas: (row.paradas || []).map((p: any) => ({
        ...p,
        recintoId: Number(p.recintoId),
        latitud: Number(p.latitud),
        longitud: Number(p.longitud),
        distanciaKm: p.distanciaKm === null ? null : Number(p.distanciaKm),
        etaMin: p.etaMin === null ? null : Number(p.etaMin),
      })),
    };
  }

  /** Crea una ruta, optimiza el orden de los recintos y persiste la geometría. */
  async planificar(dto: PlanificarRutaDto, actor: string): Promise<any> {
    const ids = dto.recintoIds.map((n) => Number(n));
    const r = await this.db.pool.query(
      `SELECT id, codigo, nombre, direccion, latitud, longitud
       FROM recintos
       WHERE id = ANY($1::bigint[])`,
      [ids],
    );

    if (r.rowCount !== ids.length) {
      throw new BadRequestException(
        'Uno o más recintos no existen o no tienen coordenadas.',
      );
    }

    const porId = new Map<number, Recinto>(
      r.rows.map(
        (row) =>
          [
            Number(row.id),
            {
              ...row,
              id: Number(row.id),
              latitud: Number(row.latitud),
              longitud: Number(row.longitud),
            },
          ] as [number, Recinto],
      ),
    );
    const seleccionados = ids.map((id) => porId.get(id)).filter(Boolean) as Recinto[];

    const origen = await this.resolverOrigen(dto);
    const optimizada = dto.optimizar !== false;
    const orden = optimizada ? ordenOptimo(origen, seleccionados) : seleccionados;

    const puntos: Punto[] = [origen, ...orden.map(aPunto)];
    const osrm = await this.rutaOsrm(puntos);

    const geometria: Punto[] =
      osrm?.puntos?.length && osrm.puntos.length >= 2
        ? osrm.puntos
        : puntos;

    const tramosRectos: number[] = [];
    let rectoTotal = 0;
    let prev = origen;
    for (const recinto of orden) {
      const d = haversineKm(prev, aPunto(recinto));
      tramosRectos.push(d);
      rectoTotal += d;
      prev = aPunto(recinto);
    }

    const distanciaKm = osrm?.distanciaKm ?? rectoTotal;
    const factor = rectoTotal > 0 ? distanciaKm / rectoTotal : 1;
    const velocidad = dto.velocidadPromedioKmh ?? 25;
    const duracionMin =
      osrm?.duracionMin ?? (distanciaKm > 0 ? (distanciaKm / velocidad) * 60 : 0);

    const codigo = this.nuevoCodigo();
    const nombre =
      dto.nombre?.trim() ||
      `Ruta ${new Date().toLocaleDateString('es-BO')} · ${orden.length} recinto${
        orden.length === 1 ? '' : 's'
      }`;

    const geojson = JSON.stringify({
      type: 'LineString',
      coordinates: geometria.map((p) => [p.lon, p.lat]),
    });

    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const ins = await client.query(
        `INSERT INTO rutas
           (codigo, nombre, chofer_id, estado, origen_lat, origen_lon, origen,
            geometria, distancia_km, duracion_min, optimizada, creada_por)
         VALUES
           ($1, $2, $3, 'planificada', $4, $5,
            ST_SetSRID(ST_MakePoint($5, $4), 4326)::geography,
            ST_SetSRID(ST_GeomFromGeoJSON($6), 4326)::geography,
            $7, $8, $9, $10)
         RETURNING id`,
        [
          codigo,
          nombre,
          dto.choferId ?? null,
          origen.lat,
          origen.lon,
          geojson,
          distanciaKm,
          duracionMin,
          optimizada,
          actor,
        ],
      );
      const rutaId = ins.rows[0].id;

      let acumulado = 0;
      for (let i = 0; i < orden.length; i++) {
        const recinto = orden[i];
        const legKm = tramosRectos[i] * factor;
        acumulado += legKm;
        const eta =
          distanciaKm > 0 ? (acumulado / distanciaKm) * duracionMin : null;

        await client.query(
          `INSERT INTO ruta_paradas
             (ruta_id, recinto_id, orden, estado, distancia_desde_anterior_km, eta_minutos)
           VALUES ($1, $2, $3, 'pendiente', $4, $5)`,
          [rutaId, recinto.id, i + 1, legKm, eta],
        );
      }

      await client.query('COMMIT');
      return this.obtenerRuta(rutaId);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  /**
   * Proyección a corto plazo: dónde debería estar el bus sobre la ruta y
   * dónde estará dentro del horizonte, según su velocidad actual o la
   * velocidad media de la regresión.
   */
  async prediccion(
    id: string,
    horizonteSegundos = 90,
    horizonteRegresionSeg = 300,
  ): Promise<any> {
    const ruta = await this.obtenerRuta(id);
    if (!ruta) throw new NotFoundException('Ruta no encontrada');

    const linea: Punto[] = (ruta.geometria || []).map(
      (p: [number, number]) => ({ lat: p[0], lon: p[1] }),
    );
    if (linea.length < 2) {
      return {
        disponible: false,
        ruta: this.resumen(ruta),
        mensaje: 'La ruta no tiene geometría de seguimiento.',
      };
    }

    const punto = await this.ultimoPunto(ruta);
    if (!punto) {
      return {
        disponible: false,
        ruta: this.resumen(ruta),
        mensaje: 'Todavía no hay puntos GPS para esta ruta o chofer.',
      };
    }

    const proy = proyectarEnLinea(linea, {
      lat: Number(punto.latitud),
      lon: Number(punto.longitud),
    });
    if (!proy) {
      return {
        disponible: false,
        ruta: this.resumen(ruta),
        mensaje: 'No se pudo proyectar la posición sobre la ruta.',
      };
    }

    const horizonte = Math.min(
      Math.max(Number(horizonteSegundos) || 90, 15),
      300,
    );
    const actualKmh = Number(punto.velocidad_kmh) || 0;
    let velocidadBase = actualKmh;
    if (velocidadBase < VELOCIDAD_MINIMA_KMH) {
      velocidadBase = (await this.velocidadRegresion(ruta.choferId)) ?? 25;
    }
    const velocidadUsada = Math.min(Math.max(velocidadBase, 5), 90);

    const deltaM = (velocidadUsada / 3.6) * horizonte;
    const fraccionFin = Math.min(1, proy.fraccion + deltaM / proy.largoM);
    const puntoFin = puntoEnFraccion(linea, fraccionFin);
    const tramo = recortarLinea(linea, proy.fraccion, fraccionFin).map((p) => [
      p.lat,
      p.lon,
    ]);

    const paradas = (ruta.paradas || []).map((p: any) => {
      const pr = proyectarEnLinea(linea, {
        lat: p.latitud,
        lon: p.longitud,
      });
      const restanteM = pr
        ? Math.max(0, (pr.fraccion - proy.fraccion) * proy.largoM)
        : null;
      return {
        ...p,
        fraccion: pr ? Number(pr.fraccion.toFixed(6)) : null,
        superada: pr ? pr.fraccion < proy.fraccion - 0.002 : false,
        distanciaRestanteM:
          restanteM === null ? null : Math.round(restanteM),
        etaMinRestante:
          restanteM === null
            ? null
            : Number(((restanteM / 1000 / velocidadUsada) * 60).toFixed(1)),
        llegando:
          haversineKm(
            { lat: Number(punto.latitud), lon: Number(punto.longitud) },
            { lat: p.latitud, lon: p.longitud },
          ) <= LLEGADA_TOLERANCIA_KM,
      };
    });

    const pendientes = paradas.filter((p: any) => p.estado === 'pendiente');
    const siguiente =
      pendientes.find(
        (p: any) => (p.fraccion ?? 1) >= proy.fraccion - 0.001,
      ) ||
      pendientes[0] ||
      null;

    const cercanas = pendientes.filter(
      (p: any) =>
        haversineKm(
          { lat: Number(punto.latitud), lon: Number(punto.longitud) },
          { lat: p.latitud, lon: p.longitud },
        ) <= LLEGADA_TOLERANCIA_KM,
    );
    const fueraDeOrden =
      !!siguiente &&
      cercanas.some((p: any) => Number(p.orden) > Number(siguiente.orden));

    // Regresión lineal de posición sobre la ruta: s(t) = β0 + β1·t.
    // Devuelve un dato concreto a 5 minutos (configurable).
    const regresion = await this.regresionPosicion(
      ruta,
      linea,
      proy,
      horizonteRegresionSeg,
      paradas,
    );

    return {
      disponible: true,
      ruta: this.resumen(ruta),
      actualizadoEn: new Date().toISOString(),
      actual: {
        lat: Number(punto.latitud),
        lon: Number(punto.longitud),
        velocidadKmh: Number(actualKmh.toFixed(1)),
        timestamp: punto.timestamp_evento,
      },
      puntoRuta: proy.punto,
      desvioMetros: Math.round(proy.distanciaMetros),
      enRuta: proy.distanciaMetros <= DESVIO_TOLERANCIA_M,
      avancePct: Number((proy.fraccion * 100).toFixed(1)),
      distanciaRestanteM: Math.round((1 - proy.fraccion) * proy.largoM),
      siguienteParada: siguiente,
      fueraDeOrden,
      paradas,
      regresion,
      proyeccion: {
        horizonteSegundos: horizonte,
        velocidadUsadaKmh: Number(velocidadUsada.toFixed(1)),
        distanciaMetros: Math.round(deltaM),
        fraccion: Number(fraccionFin.toFixed(6)),
        punto: puntoFin,
        tramo,
        finDeRuta: fraccionFin >= 0.999,
      },
    };
  }

  // ---------------------------------------------------------------------
  // Internos
  // ---------------------------------------------------------------------

  /**
   * Regresión lineal de posición sobre la ruta.
   *
   * Variable dependiente  (Y): distancia recorrida sobre la ruta (km).
   * Variable independiente (X): tiempo transcurrido (min).
   * Modelo: s(t) = β0 + β1·t, donde β1 es la velocidad media (km/min).
   *
   * La distancia de cada punto GPS se obtiene proyectándolo sobre la
   * polilínea de la ruta (map-matching), no con la distancia GPS cruda:
   * así el ajuste no se contamina con rebotes ni con el ancho de la calle.
   */
  private async regresionPosicion(
    ruta: any,
    linea: Punto[],
    proy: Proyeccion,
    horizonteSeg: number,
    paradas: any[],
  ): Promise<any> {
    const horizonte = Math.min(
      Math.max(Number(horizonteSeg) || 300, 60),
      900,
    );
    const base = {
      modelo: 's(t) = β0 + β1·t',
      variableDependiente: 'Distancia recorrida sobre la ruta (km)',
      variableIndependiente: 'Tiempo transcurrido (min)',
      horizonteSegundos: horizonte,
    };

    let puntos = await this.puntosDeRuta(ruta.id, 60);
    if (puntos.length < 5 && ruta.choferId) {
      puntos = await this.puntosDeChofer(ruta.choferId, 60);
    }

    if (puntos.length < 5) {
      return {
        ...base,
        disponible: false,
        muestras: puntos.length,
        mensaje:
          'Se necesitan al menos 5 puntos GPS sobre la ruta para ajustar la regresión.',
      };
    }

    const muestras = puntos
      .map((p: any) => {
        const pr = proyectarEnLinea(linea, {
          lat: Number(p.latitud),
          lon: Number(p.longitud),
        });
        if (!pr) return null;
        return {
          ts: new Date(p.timestamp_evento).getTime(),
          sKm: (pr.fraccion * pr.largoM) / 1000,
          desvioM: pr.distanciaMetros,
        };
      })
      .filter((m: any) => m && m.desvioM <= 250);

    if (muestras.length < 5) {
      return {
        ...base,
        disponible: false,
        muestras: muestras.length,
        mensaje:
          'Muy pocos puntos GPS están sobre la ruta para ajustar la regresión.',
      };
    }

    const t0 = muestras[0].ts;
    const ajuste = regresionMco(
      muestras.map((m: any) => ({
        x: (m.ts - t0) / 60000,
        y: m.sKm,
      })),
    );
    if (!ajuste) {
      return {
        ...base,
        disponible: false,
        muestras: muestras.length,
        mensaje: 'No se pudo ajustar la regresión con los puntos disponibles.',
      };
    }

    const ultima = muestras[muestras.length - 1];
    const tAhora = (ultima.ts - t0) / 60000;
    const largoKm = proy.largoM / 1000;
    const sAhora = proy.fraccion * largoKm;
    const sPredicha = Math.min(
      Math.max(
        ajuste.beta0 + ajuste.beta1 * (tAhora + horizonte / 60),
        sAhora,
      ),
      largoKm,
    );
    const fraccionPredicha = largoKm > 0 ? sPredicha / largoKm : 0;
    const punto = puntoEnFraccion(linea, fraccionPredicha);
    const velocidadKmh = ajuste.beta1 * 60;
    const avanceM = Math.max(0, (sPredicha - sAhora) * 1000);
    const finDeRuta = fraccionPredicha >= 0.999;

    const pendientes = paradas.filter((p: any) => p.estado === 'pendiente');
    const siguiente =
      pendientes.find(
        (p: any) => (p.fraccion ?? 1) >= fraccionPredicha - 0.001,
      ) || null;
    const distanciaParadaM =
      siguiente && siguiente.fraccion != null
        ? Math.max(0, (siguiente.fraccion - fraccionPredicha) * proy.largoM)
        : null;
    const etaParadaMin =
      distanciaParadaM != null && ajuste.beta1 > 0.001
        ? Number((distanciaParadaM / 1000 / ajuste.beta1).toFixed(1))
        : null;

    const edadMin = (Date.now() - ultima.ts) / 60000;
    const confiable =
      ajuste.n >= 8 &&
      ajuste.r2 >= 0.5 &&
      ajuste.beta1 > 0.05 &&
      edadMin <= 10;
    let motivo: string | null = null;
    if (!confiable) {
      if (edadMin > 10) {
        motivo = 'El último GPS tiene más de 10 minutos.';
      } else if (ajuste.beta1 <= 0.05) {
        motivo = 'El vehículo está detenido o sin tendencia de avance.';
      } else if (ajuste.r2 < 0.5) {
        motivo = 'Los datos todavía no describen una tendencia estable.';
      } else {
        motivo = 'Pocas muestras para una predicción robusta.';
      }
    }

    return {
      ...base,
      disponible: true,
      muestras: ajuste.n,
      ventanaMin: Number(tAhora.toFixed(1)),
      beta0: Number(ajuste.beta0.toFixed(6)),
      beta1: Number(ajuste.beta1.toFixed(6)),
      r2: Number(ajuste.r2.toFixed(4)),
      velocidadKmh: Number(velocidadKmh.toFixed(1)),
      sActualKm: Number(sAhora.toFixed(3)),
      sPredichaKm: Number(sPredicha.toFixed(3)),
      avanceM: Math.round(avanceM),
      punto,
      tramo: recortarLinea(linea, proy.fraccion, fraccionPredicha).map((p) => [
        p.lat,
        p.lon,
      ]),
      finDeRuta,
      siguienteParada: siguiente
        ? {
            orden: siguiente.orden,
            codigo: siguiente.codigo,
            nombre: siguiente.nombre,
            distanciaM: Math.round(distanciaParadaM ?? 0),
            etaMin: etaParadaMin,
          }
        : null,
      confiable,
      motivo,
    };
  }

  private async puntosDeRuta(rutaId: string, limite: number): Promise<any[]> {
    const r = await this.db.pool.query(
      `SELECT latitud, longitud, velocidad_kmh, timestamp_evento
       FROM puntos_gps
       WHERE ruta_id = $1::uuid
       ORDER BY timestamp_evento DESC
       LIMIT $2`,
      [rutaId, limite],
    );
    return r.rows.reverse();
  }

  private async puntosDeChofer(
    choferId: string,
    limite: number,
  ): Promise<any[]> {
    const r = await this.db.pool.query(
      `SELECT latitud, longitud, velocidad_kmh, timestamp_evento
       FROM puntos_gps
       WHERE chofer_id = $1::uuid
       ORDER BY timestamp_evento DESC
       LIMIT $2`,
      [choferId, limite],
    );
    return r.rows.reverse();
  }

  private resumen(ruta: any) {
    return {
      id: ruta.id,
      codigo: ruta.codigo,
      nombre: ruta.nombre,
      estado: ruta.estado,
      distanciaKm: ruta.distanciaKm,
      duracionMin: ruta.duracionMin,
      paradas: ruta.paradas?.length ?? 0,
    };
  }

  private async resolverOrigen(dto: PlanificarRutaDto): Promise<Punto> {
    if (dto.origenLat != null && dto.origenLon != null) {
      return { lat: Number(dto.origenLat), lon: Number(dto.origenLon) };
    }

    if (dto.choferId) {
      const r = await this.db.pool.query(
        `SELECT latitud, longitud
         FROM puntos_gps
         WHERE chofer_id = $1
         ORDER BY timestamp_evento DESC
         LIMIT 1`,
        [dto.choferId],
      );
      if (r.rows[0]) {
        return {
          lat: Number(r.rows[0].latitud),
          lon: Number(r.rows[0].longitud),
        };
      }
    }

    // Centro de Cochabamba como origen por defecto.
    return { lat: -17.3895, lon: -66.1568 };
  }

  private async ultimoPunto(ruta: any): Promise<any | null> {
    const r = await this.db.pool.query(
      `SELECT latitud, longitud, velocidad_kmh, timestamp_evento
       FROM puntos_gps
       WHERE (ruta_id = $1::uuid)
          OR ($2::uuid IS NOT NULL AND chofer_id = $2::uuid)
       ORDER BY (ruta_id = $1::uuid) DESC, timestamp_evento DESC
       LIMIT 1`,
      [ruta.id, ruta.choferId ?? null],
    );
    return r.rows[0] ?? null;
  }

  private async velocidadRegresion(choferId?: string): Promise<number | null> {
    if (!choferId) return null;
    try {
      const r = await this.db.pool.query(
        `SELECT eta_beta1_km_min * 60 AS velocidad
         FROM v_regresion_lineal_smre
         WHERE chofer_id = $1
         ORDER BY ultima_lectura DESC
         LIMIT 1`,
        [choferId],
      );
      const v = Number(r.rows[0]?.velocidad);
      return Number.isFinite(v) && v > 0 ? v : null;
    } catch {
      return null;
    }
  }

  private nuevoCodigo(): string {
    const fecha = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const azar = Math.random().toString(16).slice(2, 6).toUpperCase();
    return `RUTA-${fecha}-${azar}`;
  }

  /**
   * Geometría por calles con OSRM. Si `OSRM_URL` no está configurado o el
   * servicio falla, se usa la línea directa entre paradas.
   */
  /** Pública: también la usa el ruteo masivo (fase 5) al ver y confirmar. */
  async rutaOsrm(
    puntos: Punto[],
  ): Promise<{ puntos: Punto[]; distanciaKm: number; duracionMin: number } | null> {
    const base = (process.env.OSRM_URL || '').trim().replace(/\/+$/, '');
    if (!base || puntos.length < 2) return null;

    const coords = puntos
      .map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`)
      .join(';');
    // Las mismas paradas dan el mismo trazado: se reutiliza (ver la propuesta,
    // moverla y confirmarla no repiten consultas al servidor de rutas).
    const enCache = this.cacheOsrm.get(coords);
    if (enCache) return enCache;
    const r = await this.consultarOsrm(base, coords);
    if (r) {
      if (this.cacheOsrm.size >= 2000) this.cacheOsrm.delete(this.cacheOsrm.keys().next().value as string);
      this.cacheOsrm.set(coords, r);
    }
    return r;
  }

  private readonly cacheOsrm = new Map<string, { puntos: Punto[]; distanciaKm: number; duracionMin: number }>();

  private async consultarOsrm(
    base: string,
    coords: string,
  ): Promise<{ puntos: Punto[]; distanciaKm: number; duracionMin: number } | null> {
    const url = `${base}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) return null;
      const data: any = await resp.json();
      const ruta = data?.routes?.[0];
      const coordsGeo = ruta?.geometry?.coordinates;
      if (!Array.isArray(coordsGeo) || coordsGeo.length < 2) return null;

      return {
        puntos: coordsGeo.map((c: number[]) => ({ lat: c[1], lon: c[0] })),
        distanciaKm: Number(ruta.distance) / 1000,
        duracionMin: Number(ruta.duration) / 60,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
