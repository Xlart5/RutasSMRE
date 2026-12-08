// Pruebas de la cronología (requiere `npm run build`).
// Ejecutar: node --test test/cronologia.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { depurar, resumir, segmentar, simplificar, tramosSinConexion } from '../dist/timeline/segmentar.js';

const T0 = Date.parse('2026-12-05T06:00:00-04:00');
const CDL = { lat: -17.3340774, lon: -66.2307009 };
const RECINTO = { lat: -17.39, lon: -66.16 };

/** Día típico: 20 min en el CDL, viaje de 30 min, 40 min en el recinto, regreso. */
function dia() {
  const p = [];
  let t = T0;
  const quieto = (lugar, minutos) => {
    for (let m = 0; m < minutos * 2; m++, t += 30_000) {
      p.push({ lat: lugar.lat + (Math.random() - 0.5) * 0.0002, lon: lugar.lon + (Math.random() - 0.5) * 0.0002, ts: t, velocidadKmh: 0, precisionM: 8 });
    }
  };
  const viaje = (a, b, minutos) => {
    for (let s = 0; s <= minutos * 15; s++, t += 4_000) {
      const f = s / (minutos * 15);
      p.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, ts: t, velocidadKmh: 40, precisionM: 6 });
    }
  };
  quieto(CDL, 20);
  viaje(CDL, RECINTO, 30);
  quieto(RECINTO, 40);
  viaje(RECINTO, CDL, 30);
  quieto(CDL, 10);
  return p;
}

test('un día típico: 3 paradas (CDL, recinto, CDL) y 2 trayectos alternados', () => {
  const { segmentos } = segmentar(dia());
  assert.deepEqual(segmentos.map((s) => s.tipo), ['parada', 'trayecto', 'parada', 'trayecto', 'parada']);
  const [p1, t1, p2] = segmentos;
  assert.ok(Math.abs((p1.fin - p1.inicio) / 60_000 - 20) < 1.5);
  assert.ok(Math.abs(t1.distanciaKm - 10.2) < 1, `distancia ${t1.distanciaKm}`);
  assert.equal(t1.modo, 'vehiculo');
  assert.ok(Math.abs(p2.lat - RECINTO.lat) < 0.001);
  const r = resumir(segmentos);
  assert.equal(r.paradas, 3);
  assert.ok(r.enMovimientoMin >= 58 && r.enMovimientoMin <= 62, JSON.stringify(r));
});

test('detenerse menos de 4 minutos no cuenta como parada (semáforo)', () => {
  const p = [];
  let t = T0;
  for (let k = 0; k < 30; k++, t += 4_000) p.push({ lat: -17.39 + k * 0.0004, lon: -66.16, ts: t, velocidadKmh: 40 });
  for (let k = 0; k < 20; k++, t += 4_000) p.push({ lat: -17.39 + 30 * 0.0004, lon: -66.16, ts: t, velocidadKmh: 0 });
  for (let k = 0; k < 30; k++, t += 4_000) p.push({ lat: -17.39 + (31 + k) * 0.0004, lon: -66.16, ts: t, velocidadKmh: 40 });
  const { segmentos } = segmentar(p);
  assert.deepEqual(segmentos.map((s) => s.tipo), ['trayecto']);
});

test('se descartan puntos imprecisos y saltos imposibles', () => {
  const p = [
    { lat: -17.39, lon: -66.16, ts: T0, precisionM: 5 },
    { lat: -17.39, lon: -66.16, ts: T0 + 4000, precisionM: 500 },
    { lat: -16.0, lon: -65.0, ts: T0 + 8000, precisionM: 5 },
    { lat: -17.3901, lon: -66.16, ts: T0 + 12000, precisionM: 5 },
  ];
  assert.equal(depurar(p).length, 2);
});

test('Douglas-Peucker conserva extremos, esquinas y el tiempo de cada punto', () => {
  const recta = Array.from({ length: 100 }, (_, k) => ({ lat: -17.39 + k * 0.0001, lon: -66.16, ts: T0 + k * 1000 }));
  const esquina = Array.from({ length: 100 }, (_, k) => ({ lat: -17.39 + 99 * 0.0001, lon: -66.16 + k * 0.0001, ts: T0 + (100 + k) * 1000 }));
  const s = simplificar([...recta, ...esquina], 5);
  assert.ok(s.length <= 4, `quedaron ${s.length}`);
  assert.equal(s[0].ts, T0);
  assert.equal(s[s.length - 1].ts, T0 + 199_000);
});

test('sin puntos o con uno solo no falla', () => {
  assert.deepEqual(segmentar([]).segmentos, []);
  assert.deepEqual(segmentar([{ lat: -17.39, lon: -66.16, ts: T0 }]).segmentos, []);
});

// ---------------------------------------------------------------- sin conexión

/** Un punto cada 30 s; `sin` marca los minutos sin conexión [desde, hasta). */
function conCortes(minutos, sin, envio) {
  const p = [];
  for (let k = 0; k < minutos * 2; k++) {
    const ts = T0 + k * 30_000;
    const min = k / 2;
    const offline = sin.some(([a, b]) => min >= a && min < b);
    p.push({ ts, conectado: !offline, recibido: offline ? envio(ts) : ts + 1_000 });
  }
  return p;
}

test('detecta un corte de conexión, su duración y cuándo se enviaron los puntos', () => {
  const vuelta = T0 + 25 * 60_000;
  const cortes = tramosSinConexion(conCortes(40, [[10, 25]], () => vuelta + 5_000));
  assert.equal(cortes.length, 1);
  const c = cortes[0];
  assert.equal(c.inicio, T0 + 10 * 60_000);
  assert.equal(c.fin, vuelta, 'termina con el primer punto de nuevo con conexión');
  assert.equal(c.duracionMs, 15 * 60_000);
  assert.equal(c.puntos, 30);
  assert.equal(c.enviadoEn, vuelta + 5_000);
  assert.equal(c.enCurso, false);
});

test('separa dos cortes y descarta parpadeos de menos de 1 min', () => {
  const p = conCortes(60, [[5, 12], [30, 45]], (ts) => ts + 60_000);
  // Parpadeo: un solo punto sin conexión.
  p.find((x) => x.ts === T0 + 50 * 60_000).conectado = false;
  const cortes = tramosSinConexion(p);
  assert.equal(cortes.length, 2);
  assert.deepEqual(cortes.map((c) => c.duracionMs / 60_000), [7, 15]);
});

test('un corte que sigue al final del día queda en curso', () => {
  const cortes = tramosSinConexion(conCortes(20, [[15, 99]], () => null));
  assert.equal(cortes.length, 1);
  assert.equal(cortes[0].enCurso, true);
  assert.equal(cortes[0].fin, T0 + 19.5 * 60_000);
  assert.equal(cortes[0].enviadoEn, null);
});

test('sin datos de conexión (celulares antiguos) no hay cortes', () => {
  const p = conCortes(20, [], () => null).map(({ ts }) => ({ ts }));
  assert.deepEqual(tramosSinConexion(p), []);
});
