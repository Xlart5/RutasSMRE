// Pruebas de la cronología (requiere `npm run build`).
// Ejecutar: node --test test/cronologia.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { depurar, resumir, segmentar, simplificar } from '../dist/timeline/segmentar.js';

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
