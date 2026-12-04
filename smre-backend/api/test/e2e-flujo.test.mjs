// Prueba e2e del flujo electoral completo, de punta a punta, contra una API
// real conectada a una base de datos DESECHABLE (nunca la de producción).
// La forma recomendada de ejecutarla es scripts/pruebas-e2e.ps1, que crea la
// base `smre_e2e`, levanta la API, corre esta prueba y limpia todo.
//
// Requiere: AUTH_ENABLED=false en la API de prueba (el panel actúa sin token;
// la app se identifica con el token de dispositivo que devuelve el registro).
// Uso manual: SMRE_BASE_URL=http://localhost:3997 node --test test/e2e-flujo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

const BASE = process.env.SMRE_BASE_URL || 'http://localhost:3997';
if (/smre\.site/.test(BASE)) throw new Error('La prueba e2e escribe datos: no la ejecute contra producción.');

const uuidChofer = (imei) => {
  const h = createHash('md5').update(`smre:chofer:${imei}`).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};

async function api(metodo, ruta, cuerpo, token) {
  const formulario = cuerpo instanceof FormData;
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: {
      ...(cuerpo && !formulario ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: cuerpo ? (formulario ? cuerpo : JSON.stringify(cuerpo)) : undefined,
  });
  const texto = await r.text();
  let datos;
  try {
    datos = JSON.parse(texto);
  } catch {
    datos = texto;
  }
  return { status: r.status, datos };
}

async function ok(metodo, ruta, cuerpo, token) {
  const r = await api(metodo, ruta, cuerpo, token);
  assert.ok(r.status >= 200 && r.status < 300, `${metodo} ${ruta} → ${r.status} ${JSON.stringify(r.datos)}`);
  return r.datos;
}

/** Evento "salida del CDL" en multipart, como lo envía la app. */
const salida = (p) => {
  const f = new FormData();
  f.append('tipo', 'salida_cdl');
  f.append('latitud', String(p.latitud));
  f.append('longitud', String(p.longitud));
  return f;
};

// Estado compartido entre pasos (se ejecutan en orden).
const e = { notarios: [], maletas: [] };

test('1. la API responde y la base es la de pruebas (vacía de notarios)', async () => {
  const salud = await ok('GET', '/health');
  assert.equal(salud.database, 'ok');
  const prep = await ok('GET', '/asignacion/preparacion');
  assert.equal(prep.notarios, 0, 'la base de pruebas debe empezar sin notarios');
  const cdl = await ok('GET', '/ruteo/preparacion');
  e.cdl = cdl.cdls[0];
  assert.ok(e.cdl, 'se necesita al menos un CDL');
  const { items } = await ok('GET', '/recintos?limite=900');
  // Dos recintos reales cercanos al CDL de Cochabamba (Quillacollo/Tiquipaya).
  const cercanos = items
    .filter((r) => r.provincia === 'Quillacollo' && r.latitud != null)
    .slice(0, 3);
  assert.equal(cercanos.length, 3);
  [e.r1, e.r2, e.r3] = cercanos;
});

test('2. dos notarios se registran desde la app con su domicilio', async () => {
  for (const [i, recinto] of [[1, e.r1], [2, e.r2]]) {
    const imei = `35999000000000${i}`;
    const reg = await ok('POST', '/dispositivos/registrar', {
      imei,
      choferId: uuidChofer(imei),
      fingerprint: `e2e-huella-${i}`,
      nombre: `E2E Notario ${i}`,
      cargo: 'Notario electoral',
      carnet: `E2E-${i}`,
      circunscripcion: recinto.circunscripcion,
      municipio: recinto.municipio,
      provincia: recinto.provincia,
      nombres: `E2E ${i}`,
      apellidos: 'Prueba',
      telefono: '70000000',
      domicilioDireccion: 'Calle de prueba',
      domicilioLat: recinto.latitud + 0.002,
      domicilioLon: recinto.longitud + 0.002,
    });
    assert.ok(reg.token, 'el registro devuelve el token del dispositivo');
    assert.equal(reg.notario.vinculado, true, JSON.stringify(reg.notario));
    e.notarios.push({ token: reg.token, choferId: uuidChofer(imei), id: reg.notario.notarioId, recinto });
  }
  const lista = await ok('GET', '/notarios?q=E2E-');
  assert.equal((lista.items ?? lista).length, 2);
});

test('3. maletas por recinto (dato del OEP) y maletas registradas sin recinto', async () => {
  const imp = await ok('POST', '/asignacion/mesas/importar', {
    filas: [{ codigo: e.r1.codigo, mesas: 4 }, { codigo: e.r2.codigo, mesas: 3 }],
  });
  assert.equal(imp.actualizados, 2);
  const gen = await ok('POST', '/asignacion/mesas/generar', {});
  assert.equal(gen.mesasCreadas, 7);

  e.cupo = { [e.r1.id]: 4, [e.r2.id]: 3 };
  // El OEP no informa qué maleta va a cada recinto: se registran sin recinto.
  for (let k = 0; k < 7; k++) {
    const m = await ok('POST', '/maletas', { descripcion: 'Maleta e2e' });
    e.maletas.push({ codigo: m.codigo_qr ?? m.codigo, payload: m.qrPayload });
  }
  const prep = await ok('GET', '/asignacion/preparacion');
  assert.equal(prep.mesas_generadas, 7);
  assert.equal(prep.mesas_con_maleta, 0, 'ninguna maleta queda preasignada');
});

test('3b. el TED ajusta la cantidad de maletas de un recinto (+1 / −1)', async () => {
  const ruta = `/recintos/${e.r1.id}/mesas`;
  assert.equal((await api('PATCH', ruta, { numMesas: -1 })).status, 400);
  assert.equal((await api('PATCH', ruta, { numMesas: 201 })).status, 400);

  let r = await ok('PATCH', ruta, { numMesas: 6 });
  assert.equal(r.num_mesas, 6);
  assert.equal((await ok('GET', `/recintos/${e.r1.id}`)).mesas, 6, 'se crean las mesas nuevas');
  r = await ok('PATCH', ruta, { numMesas: 5 });
  assert.equal((await ok('GET', `/recintos/${e.r1.id}`)).mesas, 5, 'se quita la última mesa vacía');
  await ok('PATCH', ruta, { numMesas: 4 });
  const d = await ok('GET', `/recintos/${e.r1.id}`);
  assert.equal(d.num_mesas, 4);
  assert.equal(d.mesas, 4);
  const cambios = d.eventos.filter((x) => x.tipo === 'maletas');
  assert.equal(cambios.length, 3);
  e.maletasR1 = ruta;
  assert.deepEqual([cambios[0].detalle.anterior, cambios[0].detalle.nuevo], [5, 4]);
  assert.equal((await ok('GET', '/asignacion/preparacion')).mesas_generadas, 7);
});

test('4. asignación por cercanía: cada notario recibe las mesas de su zona (3 a 6)', async () => {
  const gen = await ok('POST', '/asignacion/generar', { soloHabilitados: false });
  assert.equal(gen.metricas.notariosAsignados, 2);
  assert.equal(gen.metricas.mesasSinNotario, 0);
  for (const carga of Object.keys(gen.metricas.cargaPorNotario).map(Number)) {
    assert.ok(carga >= 3 && carga <= 6, `carga ${carga} fuera de 3–6`);
  }
  assert.ok(gen.metricas.distanciaMaximaKm < 2, 'cada notario queda cerca de su domicilio');
  await ok('POST', `/asignacion/lotes/${gen.loteId}/confirmar`, {});
  // Bajar la cantidad dejaría sin lugar a un notario ya asignado: se rechaza.
  const ocupada = await api('PATCH', e.maletasR1, { numMesas: 3 });
  assert.equal(ocupada.status, 409, JSON.stringify(ocupada.datos));
  for (const n of e.notarios) {
    const mio = await ok('GET', '/recintos/mi-recinto', null, n.token);
    assert.equal(String(mio.recinto?.id), String(n.recinto.id), 'cada notario queda en el recinto de su domicilio');
  }
});

test('5. verificación del recinto desde la app y depuración de otro recinto', async () => {
  const n = e.notarios[0];
  const claves = (await ok('GET', '/recintos/checklist', null, n.token)).map((c) => c.clave);
  const datos = new FormData();
  datos.append('checklist', JSON.stringify(Object.fromEntries(claves.map((c) => [c, true]))));
  datos.append('cumple', 'true');
  datos.append('latitud', String(n.recinto.latitud));
  datos.append('longitud', String(n.recinto.longitud));
  await ok('POST', `/recintos/${n.recinto.id}/verificacion`, datos, n.token);
  const r = await ok('GET', `/recintos/${n.recinto.id}`);
  assert.equal(r.estado_verificacion ?? r.recinto?.estado_verificacion, 'habilitado');

  // Verificar lejos del recinto se rechaza.
  const lejos = new FormData();
  lejos.append('checklist', JSON.stringify(Object.fromEntries(claves.map((c) => [c, true]))));
  lejos.append('cumple', 'true');
  lejos.append('latitud', String(n.recinto.latitud + 0.05));
  lejos.append('longitud', String(n.recinto.longitud));
  assert.equal((await api('POST', `/recintos/${n.recinto.id}/verificacion`, lejos, n.token)).status, 400);

  // Un recinto depurado ya no acepta maletas nuevas.
  await ok('POST', `/recintos/${e.r3.id}/depurar`, { motivo: 'Prueba e2e: el recinto no cumple' });
  const rechazo = await api('POST', '/maletas', { recinto: { codigo: e.r3.codigo, nombre: e.r3.nombre } });
  assert.ok(rechazo.status >= 400 && rechazo.status < 500, `maleta en recinto depurado → ${rechazo.status}`);
  assert.equal((await api('PATCH', `/recintos/${e.r3.id}/mesas`, { numMesas: 2 })).status, 409, 'ni cambia su cantidad de maletas');
});

test('6. UGLE registra un vehículo y el modelo completa su capacidad', async () => {
  const modelos = await ok('GET', '/ugle/modelos');
  const minibus = modelos.find((m) => m.tipo === 'minibus') ?? modelos[0];
  const v = await ok('POST', '/ugle/vehiculos', {
    placa: '1234EZE',
    modeloId: Number(minibus.id),
    choferNombre: 'Chofer E2E',
    choferTelefono: '71111111',
    cdlId: Number(e.cdl.id),
  });
  e.vehiculo = v;
  const detalle = await ok('GET', `/ugle/vehiculos/${v.id}`);
  assert.ok(Number(detalle.asientos) > 0, 'los asientos se toman del modelo');
  const repetido = await api('POST', '/ugle/vehiculos', { placa: '1234EZE', modeloId: Number(minibus.id) });
  assert.equal(repetido.status, 409, 'la placa no se puede repetir');
});

test('7. generación de rutas: los notarios viajan con TODAS sus maletas', async () => {
  const gen = await ok('POST', '/ruteo/generar', { cdlId: Number(e.cdl.id) });
  assert.ok(gen.loteId, JSON.stringify(gen));
  const lote = await ok('GET', `/ruteo/lotes/${gen.loteId}`);
  const texto = JSON.stringify(lote);
  for (const n of e.notarios) assert.ok(texto.includes(n.id), 'cada notario aparece en el plan');
  const trazos = await ok('GET', `/ruteo/lotes/${gen.loteId}/geometrias`);
  assert.equal(typeof trazos, 'object', 'sin OSRM responde vacío y el mapa usa línea recta');
  await ok('POST', `/ruteo/lotes/${gen.loteId}/confirmar`, {});
  for (const n of e.notarios) {
    const viaje = await ok('GET', '/despliegue/mi-viaje', null, n.token);
    assert.ok(viaje.ruta, `notario sin vehículo: ${JSON.stringify(gen)}`);
    assert.equal(viaje.maletas.length, e.cupo[n.recinto.id], 'viaja con TODAS sus maletas');
  }
});

test('8. día del despliegue: recibe N maletas en el CDL, inicio del viaje y GPS en vivo', async () => {
  const n = e.notarios[0];
  let viaje = await ok('GET', '/despliegue/mi-viaje', null, n.token);
  assert.ok(viaje.ruta, 'el notario ve su vehículo y su ruta');
  assert.equal(viaje.maletas.length, 4);
  assert.equal(viaje.puedeIniciar, false, 'no puede salir sin escanear sus maletas');
  assert.equal((await api('POST', '/despliegue/iniciar', { lat: e.cdl.latitud ?? -17.334, lon: e.cdl.longitud ?? -66.23 }, n.token)).status, 409);

  const cdl = { latitud: -17.3340774, longitud: -66.2307009 };
  // Otro notario recibe una maleta: queda a su cargo y el primero no la puede tomar.
  const otro = e.notarios[1];
  const deOtro = e.maletas[6];
  await ok('POST', `/maletas/${deOtro.codigo}/evento`, salida(cdl), otro.token);
  const rechazo = await api('POST', `/maletas/${deOtro.codigo}/evento`, salida(cdl), n.token);
  assert.equal(rechazo.status, 403, `maleta de otro notario → ${rechazo.status}`);
  const v = await ok('POST', '/maletas/validar', { payload: deOtro.payload, ...cdl }, n.token);
  assert.equal(v.esAjena, true);

  // Recibe 4 maletas cualesquiera (su cantidad); la quinta se rechaza.
  e.mias = e.maletas.slice(0, 4);
  for (const m of e.mias) {
    // Igual que la app: valida el QR firmado y registra la salida del CDL.
    const val = await ok('POST', '/maletas/validar', { payload: m.payload, ...cdl }, n.token);
    assert.equal(val.puedeAvanzar, true, val.mensaje);
    await ok('POST', `/maletas/${m.codigo}/evento`, salida(cdl), n.token);
  }
  const quinta = e.maletas[4];
  const vq = await ok('POST', '/maletas/validar', { payload: quinta.payload, ...cdl }, n.token);
  assert.equal(vq.puedeAvanzar, false, 'con sus 4 maletas no recibe una quinta');
  assert.equal((await api('POST', `/maletas/${quinta.codigo}/evento`, salida(cdl), n.token)).status, 409);
  viaje = await ok('GET', '/despliegue/mi-viaje', null, n.token);
  assert.deepEqual(viaje.maletas.map((m) => m.codigo).sort(), e.mias.map((m) => m.codigo).sort());
  assert.equal(viaje.puedeIniciar, true, viaje.motivo);
  await ok('POST', '/despliegue/iniciar', { lat: cdl.latitud, lon: cdl.longitud }, n.token);

  // Lote GPS como lo envía la app: del CDL hacia el recinto.
  const ahora = Date.now();
  const puntos = Array.from({ length: 30 }, (_, k) => ({
    eventId: randomUUID(),
    choferId: n.choferId,
    latitud: cdl.latitud + ((n.recinto.latitud - cdl.latitud) * k) / 29,
    longitud: cdl.longitud + ((n.recinto.longitud - cdl.longitud) * k) / 29,
    velocidadKmh: 30,
    precisionMetros: 6,
    timestampEvento: new Date(ahora - (29 - k) * 4000).toISOString(),
  }));
  const lote = await ok('POST', '/gps/batch', { puntos }, n.token);
  assert.equal(lote.recibidos, 30);

  const vivo = await ok('GET', '/despliegue/posiciones');
  const yo = vivo.notarios.find((x) => x.choferId === n.choferId);
  assert.ok(yo, 'el notario aparece en el mapa en vivo');
  assert.ok(yo.placa, 'con la placa de su vehículo');
});

test('8b. al bajar la maleta en el recinto queda asignada; lejos se rechaza y avisa al TED', async () => {
  const n = e.notarios[0];
  const [m1, m2] = e.mias;
  const lejos = { latitud: n.recinto.latitud + 0.02, longitud: n.recinto.longitud };
  const cerca = { latitud: n.recinto.latitud + 0.0005, longitud: n.recinto.longitud };
  const llegada = (p) => {
    const f = new FormData();
    f.append('tipo', 'llegada_recinto');
    f.append('latitud', String(p.latitud));
    f.append('longitud', String(p.longitud));
    return f;
  };

  const vl = await ok('POST', '/maletas/validar', { payload: m1.payload, ...lejos }, n.token);
  assert.equal(vl.siguienteEvento, 'llegada_recinto');
  assert.equal(vl.puedeAvanzar, false);
  assert.match(vl.mensaje, /No está en su recinto/);
  assert.equal((await api('POST', `/maletas/${m1.codigo}/evento`, llegada(lejos), n.token)).status, 403);
  const alertas = await ok('GET', '/alertas?estado=abierta');
  const alerta = alertas.filter((a) => a.tipo === 'maleta_fuera_del_recinto' && a.metadata?.codigo === m1.codigo);
  assert.equal(alerta.length, 1, 'una sola alerta por maleta');
  assert.equal((await ok('GET', `/maletas/${m1.codigo}`)).recinto_id, null, 'lejos no se asigna');

  const vc = await ok('POST', '/maletas/validar', { payload: m1.payload, ...cerca }, n.token);
  assert.equal(vc.puedeAvanzar, true, vc.mensaje);
  await ok('POST', `/maletas/${m1.codigo}/evento`, llegada(cerca), n.token);
  await ok('POST', `/maletas/${m2.codigo}/evento`, llegada(cerca), n.token);
  const d = await ok('GET', `/maletas/${m1.codigo}`);
  assert.equal(d.estado, 'en_recinto');
  assert.equal(String(d.recinto_id), String(n.recinto.id), 'la maleta queda en el recinto del notario');
  assert.equal((await ok('GET', `/recintos/${n.recinto.id}`)).maletas, 2, 'el recinto cuenta las que llegaron');
});

test('9. cronología del día en el panel y en la app', async () => {
  const n = e.notarios[0];
  const disp = await ok('GET', '/timeline/dispositivos');
  assert.ok(disp.dispositivos.some((d) => d.chofer_id === n.choferId));
  const dia = await ok('GET', `/timeline/${n.choferId}`);
  assert.ok(dia.resumen.puntos >= 30);
  assert.ok(dia.resumen.distanciaKm > 0);
  assert.ok(dia.eventos.some((x) => x.tipo === 'inicio_recorrido'), 'incluye el inicio del recorrido');
  const mio = await ok('GET', '/timeline/mio', null, n.token);
  assert.equal(mio.choferId, n.choferId);
  assert.equal((await api('GET', '/timeline/x?fecha=2026-13-45')).status, 400);
});

// Seguridad: misma base, otra instancia de la API con AUTH_ENABLED=true.
const BASE_AUTH = process.env.SMRE_BASE_URL_AUTH;
test('10. con autenticación: sin token 401 y el celular del notario no entra al panel', { skip: !BASE_AUTH && 'defina SMRE_BASE_URL_AUTH' }, async () => {
  const rutasPanel = [
    '/notarios', '/recintos/resumen', '/asignacion/preparacion', '/asignacion/lotes',
    '/ugle/vehiculos', '/ruteo/preparacion', '/despliegue/posiciones', '/timeline/dispositivos',
  ];
  for (const ruta of [...rutasPanel, '/despliegue/mi-viaje', '/timeline/mio']) {
    const r = await fetch(BASE_AUTH + ruta);
    assert.equal(r.status, 401, `${ruta} sin token debería responder 401`);
  }
  const token = e.notarios[0].token;
  for (const ruta of rutasPanel) {
    const r = await fetch(BASE_AUTH + ruta, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(r.status, 403, `${ruta} con token de notario debería responder 403`);
  }
  const escritura = await fetch(BASE_AUTH + '/asignacion/generar', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(escritura.status, 403);
  const maletas = await fetch(BASE_AUTH + `/recintos/${e.r1.id}/mesas`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ numMesas: 9 }),
  });
  assert.equal(maletas.status, 403, 'el notario no cambia la cantidad de maletas');
  const propio = await fetch(BASE_AUTH + '/despliegue/mi-viaje', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(propio.status, 200, 'su propio viaje sí lo ve');
});
