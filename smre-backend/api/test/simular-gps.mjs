// Simulador de GPS del día de despliegue — SOLO PARA ENTORNOS DE PRUEBA.
//
// Toma los notarios simulados (CI "SIM-…") que ya tienen recinto, mesas y
// ruta confirmada, les crea un dispositivo y sus maletas "en camino", firma
// sus tokens y los mueve del CDL a su recinto enviando lotes como la app
// (un punto cada 4 s, un envío cada 10 s). Algunos se separan a propósito de
// su vehículo o salen de la ruta para probar las alertas.
//
// Uso:
//   DATABASE_URL=… DEVICE_JWT_SECRET=… SMRE_BASE_URL=http://localhost:3998 \
//     node test/simular-gps.mjs [--segundos 60] [--separados 5] [--fuera 3]
//   … node test/simular-gps.mjs --limpiar
import { createHash, createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';

const args = process.argv.slice(2);
const arg = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const BASE = process.env.SMRE_BASE_URL || 'http://localhost:3000';
const SECRETO = process.env.DEVICE_JWT_SECRET;
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const uuidDe = (texto) => {
  const h = createHash('md5').update(texto).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};

if (args.includes('--limpiar')) {
  const c = await db.query(`SELECT chofer_id FROM notarios WHERE ci LIKE 'SIM-%' AND chofer_id IS NOT NULL`);
  const ids = c.rows.map((r) => r.chofer_id);
  await db.query('DELETE FROM puntos_gps WHERE chofer_id = ANY($1::uuid[])', [ids]);
  await db.query('DELETE FROM posiciones_actuales WHERE chofer_id = ANY($1::uuid[])', [ids]);
  await db.query('DELETE FROM alertas WHERE chofer_id = ANY($1::uuid[])', [ids]);
  await db.query(`UPDATE mesas SET maleta_id = NULL WHERE maleta_id IN (SELECT id FROM maletas WHERE codigo_qr LIKE 'SIMQR-%')`);
  await db.query(`DELETE FROM maleta_eventos WHERE maleta_id IN (SELECT id FROM maletas WHERE codigo_qr LIKE 'SIMQR-%')`);
  await db.query(`DELETE FROM maletas WHERE codigo_qr LIKE 'SIMQR-%'`);
  await db.query(`UPDATE notarios SET chofer_id = NULL, dispositivo_id = NULL, viaje_iniciado_en = NULL,
                    estado = CASE WHEN recinto_id IS NULL THEN 'registrado' ELSE 'asignado' END
                  WHERE ci LIKE 'SIM-%'`);
  await db.query(`DELETE FROM dispositivos WHERE carnet LIKE 'SIM-%'`);
  console.log(`Limpieza del simulador: ${ids.length} dispositivos eliminados.`);
  await db.end();
  process.exit(0);
}

if (!SECRETO) throw new Error('Falta DEVICE_JWT_SECRET (el mismo que usa la API de prueba).');
const SEGUNDOS = arg('segundos', 60);
const SEPARADOS = arg('separados', 5);
const FUERA = arg('fuera', 3);

// 1. Notarios simulados con ruta.
const r = await db.query(`
  SELECT n.id, n.ci, n.nombres || ' ' || n.apellidos AS nombre, n.circunscripcion, n.municipio, n.provincia,
         ru.id AS ruta_id, ru.origen_lat, ru.origen_lon, rc.id AS recinto_id, rc.latitud, rc.longitud
  FROM notarios n
  JOIN rutas ru ON ru.id = n.ruta_id
  JOIN recintos rc ON rc.id = n.recinto_id
  WHERE n.ci LIKE 'SIM-%' ORDER BY n.ci`);
if (!r.rowCount) throw new Error('No hay notarios SIM con ruta: corra simular-asignacion, simular-flota y confirme rutas.');

// 2. Dispositivo, maletas "en camino" y viaje iniciado.
const notarios = [];
for (const n of r.rows) {
  const choferId = uuidDe(`smre:sim:${n.ci}`);
  await db.query(
    `INSERT INTO dispositivos (imei_hash, imei_ultimos, fingerprint, chofer_id, nombre, cargo, carnet,
       circunscripcion, municipio, provincia)
     VALUES ($1, $2, 'simulador', $3, $4, 'Notario electoral', $5, $6, $7, $8)
     ON CONFLICT (chofer_id) DO NOTHING`,
    [`sim-${n.ci}`, n.ci.slice(-4), choferId, n.nombre, n.ci, n.circunscripcion ?? 20, n.municipio ?? 'Cochabamba', n.provincia ?? 'Cercado'],
  );
  await db.query(
    `UPDATE notarios SET chofer_id = $2, estado = 'activo', viaje_iniciado_en = now() WHERE id = $1`,
    [n.id, choferId],
  );
  await db.query(
    `WITH nuevas AS (
       INSERT INTO maletas (codigo_qr, recinto_id, cdl_id, ruta_id, notario_id, estado, mesa_id)
       SELECT 'SIMQR-' || m.id, m.recinto_id, ru.cdl_id, $2, $1, 'en_camino', m.id
       FROM mesas m JOIN rutas ru ON ru.id = $2
       WHERE m.notario_id = $1 AND m.maleta_id IS NULL
       ON CONFLICT (codigo_qr) DO NOTHING
       RETURNING id, mesa_id)
     UPDATE mesas SET maleta_id = nuevas.id FROM nuevas WHERE mesas.id = nuevas.mesa_id`,
    [n.id, n.ruta_id],
  );
  const tv = await db.query('SELECT token_version FROM dispositivos WHERE chofer_id = $1', [choferId]);
  notarios.push({ ...n, choferId, ver: tv.rows[0]?.token_version ?? 0 });
}

// 3. Tokens firmados como los emite la API.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (n) => {
  const ahora = Math.floor(Date.now() / 1000);
  const cab = b64({ alg: 'HS256', typ: 'JWT' });
  const cuerpo = b64({
    sub: n.choferId, rol: 'chofer', realm_access: { roles: ['chofer'] }, ver: n.ver,
    iss: 'smre-dispositivo', aud: 'smre-api', tipo: 'dispositivo', iat: ahora, exp: ahora + 3600,
  });
  return `${cab}.${cuerpo}.${createHmac('sha256', SECRETO).update(`${cab}.${cuerpo}`).digest('base64url')}`;
};
for (const n of notarios) n.token = token(n);

// 4. Movimiento: cada vehículo recorre su ruta real (CDL → paradas) a 40 km/h
//    desde un punto inicial al azar; cada notario va con él hasta su parada.
const recorridos = new Map();
for (const rutaId of new Set(notarios.map((n) => n.ruta_id))) {
  const q = await db.query(
    `SELECT r.origen_lat, r.origen_lon, p.recinto_id, rc.latitud, rc.longitud
     FROM rutas r JOIN ruta_paradas p ON p.ruta_id = r.id JOIN recintos rc ON rc.id = p.recinto_id
     WHERE r.id = $1 ORDER BY p.orden`, [rutaId]);
  const puntosRuta = [{ lat: q.rows[0].origen_lat, lon: q.rows[0].origen_lon }];
  const paradaKm = new Map();
  let acumulado = 0;
  for (const x of q.rows) {
    const prev = puntosRuta[puntosRuta.length - 1];
    acumulado += Math.hypot((x.latitud - prev.lat) * 110.6, (x.longitud - prev.lon) * 106);
    puntosRuta.push({ lat: x.latitud, lon: x.longitud });
    paradaKm.set(Number(x.recinto_id), acumulado);
  }
  recorridos.set(rutaId, { puntos: puntosRuta, paradaKm, inicioKm: Math.random() * 3 });
}

/** Punto a d km sobre la polilínea, con la dirección del tramo (para desviar). */
const sobreRuta = (puntosRuta, d) => {
  let resto = d;
  for (let i = 1; i < puntosRuta.length; i++) {
    const a = puntosRuta[i - 1], b = puntosRuta[i];
    const nKm = (b.lat - a.lat) * 110.6, eKm = (b.lon - a.lon) * 106;
    const largo = Math.hypot(nKm, eKm);
    if (resto <= largo || i === puntosRuta.length - 1) {
      const f = largo ? Math.min(1, resto / largo) : 1;
      return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, n: nKm / (largo || 1), e: eKm / (largo || 1) };
    }
    resto -= largo;
  }
  return { ...puntosRuta[puntosRuta.length - 1], n: 0, e: 0 };
};

// Algunos se separan del vehículo o salen de la ruta (desvío perpendicular).
const mezcla = [...notarios].sort(() => 0.5 - Math.random());
mezcla.slice(0, SEPARADOS).forEach((n) => (n.desvioKm = 8));
mezcla.slice(SEPARADOS, SEPARADOS + FUERA).forEach((n) => (n.desvioKm = 12));

const posicion = (n, t) => {
  const rec = recorridos.get(n.ruta_id);
  const d = rec.inicioKm + (t / 3600) * 40;
  const miParada = rec.paradaKm.get(Number(n.recinto_id)) ?? Infinity;
  if (d >= miParada) {
    const p = sobreRuta(rec.puntos, miParada);
    return { lat: p.lat, lon: p.lon, velocidad: 0 };
  }
  const p = sobreRuta(rec.puntos, d);
  let { lat, lon } = p;
  if (n.desvioKm) {
    lat += (-p.e * n.desvioKm) / 110.6;
    lon += (p.n * n.desvioKm) / 106;
  }
  return { lat, lon, velocidad: 40 };
};

const latencias = [];
let errores = 0;
let puntos = 0;
const muestras = new Map(notarios.map((n) => [n.choferId, []]));
const t0 = Date.now();
const enviar = async (n) => {
  const lote = muestras.get(n.choferId);
  if (!lote.length) return;
  muestras.set(n.choferId, []);
  const inicio = Date.now();
  try {
    const resp = await fetch(`${BASE}/gps/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${n.token}` },
      body: JSON.stringify({ puntos: lote }),
    });
    if (!resp.ok) {
      errores++;
      if (errores <= 3) console.log('Error', resp.status, await resp.text());
    } else puntos += lote.length;
  } catch (e) {
    errores++;
  }
  latencias.push(Date.now() - inicio);
};

console.log(`Simulando ${notarios.length} notarios durante ${SEGUNDOS} s (${SEPARADOS} separados, ${FUERA} fuera de ruta)…`);
for (let s = 0; s < SEGUNDOS; s += 2) {
  const t = (Date.now() - t0) / 1000;
  // Muestras cada 4 s (como el GPS adaptativo en movimiento).
  if (s % 4 === 0) {
    for (const n of notarios) {
      const p = posicion(n, t);
      muestras.get(n.choferId).push({
        eventId: randomUUID(), choferId: n.choferId, latitud: p.lat, longitud: p.lon,
        velocidadKmh: p.velocidad, precisionMetros: 8, bateriaPct: 80, conectado: true,
        timestampEvento: new Date().toISOString(),
      });
    }
  }
  // Cada celular envía cada 10 s y llegan repartidos en el tiempo (como en la
  // realidad): cada uno del turno espera un instante al azar dentro de los 2 s.
  const turno = notarios.filter((_, i) => i % 5 === (s / 2) % 5);
  await Promise.all(turno.map((n) => new Promise((res) => setTimeout(() => enviar(n).then(res), Math.random() * 1900))));
  const espera = t0 + (s + 2) * 1000 - Date.now();
  if (espera > 0) await new Promise((res) => setTimeout(res, espera));
}
await Promise.all(notarios.map(enviar));

latencias.sort((a, b) => a - b);
const p = (q) => latencias[Math.min(latencias.length - 1, Math.floor(latencias.length * q))];
console.log(JSON.stringify({
  notarios: notarios.length,
  envios: latencias.length,
  puntos,
  errores,
  puntosPorSegundo: Math.round(puntos / ((Date.now() - t0) / 1000)),
  latenciaMs: { p50: p(0.5), p95: p(0.95), max: latencias[latencias.length - 1] },
  separados: mezcla.slice(0, SEPARADOS).map((n) => n.ci),
  fueraDeRuta: mezcla.slice(SEPARADOS, SEPARADOS + FUERA).map((n) => n.ci),
}));
await db.end();
