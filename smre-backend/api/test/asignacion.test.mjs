// Pruebas del optimizador de asignación (requiere `npm run build`).
// Ejecutar: node --test test/asignacion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asignarMesas, limitesRecinto, metricas } from '../dist/asignacion/optimizador.js';

// Generador pseudoaleatorio reproducible.
function azar(semilla) {
  let s = semilla >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Zonas aproximadas de Cochabamba: [lat, lon, provincia, peso]. */
const ZONAS = [
  [-17.39, -66.16, 'Cercado', 30], [-17.40, -66.28, 'Quillacollo', 18],
  [-16.97, -65.42, 'Chapare', 14], [-17.55, -65.84, 'Punata', 8],
  [-17.73, -65.19, 'Carrasco', 10], [-17.08, -66.82, 'Ayopaya', 7],
  [-18.10, -65.20, 'Campero', 5], [-17.95, -66.25, 'Capinota', 4],
  [-17.50, -66.95, 'Tapacarí', 4],
];

function escenario({ semilla, nNotarios, nRecintos, mesasMin = 1, mesasMax = 14 }) {
  const r = azar(semilla);
  const total = ZONAS.reduce((s, z) => s + z[3], 0);
  const zona = () => {
    let x = r() * total;
    for (const z of ZONAS) if ((x -= z[3]) <= 0) return z;
    return ZONAS[0];
  };
  let mesaId = 1;
  const recintos = Array.from({ length: nRecintos }, (_, j) => {
    const z = zona();
    const m = mesasMin + Math.floor(r() * (mesasMax - mesasMin + 1));
    return {
      id: j + 1, lat: z[0] + (r() - 0.5) * 0.2, lon: z[1] + (r() - 0.5) * 0.2, provincia: z[2],
      mesas: Array.from({ length: m }, () => mesaId++),
    };
  });
  const notarios = Array.from({ length: nNotarios }, (_, i) => {
    const z = zona();
    return { id: `N${i}`, lat: z[0] + (r() - 0.5) * 0.2, lon: z[1] + (r() - 0.5) * 0.2, provincia: z[2] };
  });
  return { notarios, recintos, totalMesas: mesaId - 1 };
}

function comprobarReglas({ notarios, recintos }, res) {
  const vistos = new Set();
  const mesasVistas = new Set();
  const porRecinto = new Map();
  for (const a of res.asignaciones) {
    assert.ok(!vistos.has(a.notarioId), `notario ${a.notarioId} aparece dos veces`);
    vistos.add(a.notarioId);
    const rec = recintos.find((x) => x.id === a.recintoId);
    for (const m of a.mesas) {
      assert.ok(rec.mesas.includes(m), `mesa ${m} no pertenece al recinto ${rec.id}`);
      assert.ok(!mesasVistas.has(m), `mesa ${m} asignada dos veces`);
      mesasVistas.add(m);
    }
    if (rec.mesas.length >= 3) {
      assert.ok(a.mesas.length >= 3 && a.mesas.length <= 6, `${a.notarioId} con ${a.mesas.length} mesas`);
    }
    porRecinto.set(a.recintoId, [...(porRecinto.get(a.recintoId) ?? []), a.mesas.length]);
  }
  for (const [id, cargas] of porRecinto) {
    assert.ok(Math.max(...cargas) - Math.min(...cargas) <= 1, `recinto ${id} desparejo: ${cargas}`);
  }
  for (const s of res.mesasSinNotario) for (const m of s.mesas) {
    assert.ok(!mesasVistas.has(m)); mesasVistas.add(m);
  }
  const total = recintos.reduce((s, r) => s + r.mesas.length, 0);
  assert.equal(mesasVistas.size, total, 'toda mesa está asignada o reportada');
  for (const id of res.reserva) assert.ok(!vistos.has(id));
  assert.equal(vistos.size + res.reserva.length, notarios.length);
}

test('límites de notarios por recinto', () => {
  assert.deepEqual(limitesRecinto(12, 3, 6), { kmin: 2, kmax: 4 });
  assert.deepEqual(limitesRecinto(7, 3, 6), { kmin: 2, kmax: 2 });
  assert.deepEqual(limitesRecinto(2, 3, 6), { kmin: 1, kmax: 1 });
  assert.deepEqual(limitesRecinto(0, 3, 6), { kmin: 0, kmax: 0 });
});

test('caso mínimo: el notario del Chapare recibe el recinto del Chapare', () => {
  const res = asignarMesas(
    [
      { id: 'cercado', lat: -17.39, lon: -66.16 },
      { id: 'chapare', lat: -16.97, lon: -65.42 },
    ],
    [
      { id: 1, lat: -16.98, lon: -65.43, mesas: [1, 2, 3, 4] },
      { id: 2, lat: -17.38, lon: -66.15, mesas: [5, 6, 7, 8, 9] },
    ],
    { verificarOptimo: true },
  );
  const de = Object.fromEntries(res.asignaciones.map((a) => [a.notarioId, a.recintoId]));
  assert.deepEqual(de, { chapare: 1, cercado: 2 });
  assert.equal(res.optimo, true);
});

test('cubrir mesas tiene prioridad sobre la distancia', () => {
  // Dos notarios viven junto al recinto 1 (4 mesas, admite 1); el recinto 2
  // (3 mesas) queda lejos pero no puede quedar vacío.
  const res = asignarMesas(
    [
      { id: 'a', lat: -17.39, lon: -66.16 },
      { id: 'b', lat: -17.391, lon: -66.161 },
    ],
    [
      { id: 1, lat: -17.39, lon: -66.16, mesas: [1, 2, 3, 4] },
      { id: 2, lat: -17.73, lon: -65.19, mesas: [5, 6, 7] },
    ],
  );
  assert.equal(res.mesasSinNotario.length, 0);
  assert.equal(new Set(res.asignaciones.map((a) => a.recintoId)).size, 2);
});

test('si faltan notarios, se priorizan los recintos con más mesas', () => {
  const res = asignarMesas(
    [{ id: 'unico', lat: -17.39, lon: -66.16 }],
    [
      { id: 1, lat: -17.391, lon: -66.161, mesas: [1] },
      { id: 2, lat: -17.45, lon: -66.20, mesas: [2, 3, 4, 5, 6, 7] },
    ],
  );
  assert.equal(res.asignaciones[0].recintoId, 2);
  assert.deepEqual(res.mesasSinNotario, [{ recintoId: 1, mesas: [1] }]);
});

test('escenarios aleatorios: reglas y optimalidad certificada', () => {
  for (const semilla of [1, 2, 3, 4, 5]) {
    const esc = escenario({ semilla, nNotarios: 120, nRecintos: 60 });
    const res = asignarMesas(esc.notarios, esc.recintos, { verificarOptimo: true });
    comprobarReglas(esc, res);
    assert.equal(res.optimo, true, `semilla ${semilla} no óptima`);
  }
});

test('faltan notarios: se reportan las mesas sin cubrir', () => {
  const esc = escenario({ semilla: 9, nNotarios: 20, nRecintos: 40 });
  const res = asignarMesas(esc.notarios, esc.recintos);
  comprobarReglas(esc, res);
  assert.ok(res.mesasSinNotario.length > 0);
  assert.equal(res.reserva.length, 0);
});

test('escala real: 1 400 notarios, 830 recintos, ~6 000 mesas en pocos segundos', () => {
  const esc = escenario({ semilla: 42, nNotarios: 1400, nRecintos: 830, mesasMin: 3, mesasMax: 11 });
  const t0 = Date.now();
  const res = asignarMesas(esc.notarios, esc.recintos);
  const ms = Date.now() - t0;
  comprobarReglas(esc, res);
  const m = metricas(res, esc.totalMesas);
  console.log(`  ${esc.totalMesas} mesas · ${ms} ms ·`, JSON.stringify(m));
  assert.ok(ms < 30_000, `tardó ${ms} ms`);
  // Hay notarios de sobra: ninguna maleta puede quedar sin notario.
  assert.equal(m.mesasSinNotario, 0);
});
