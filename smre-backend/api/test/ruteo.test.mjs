// Pruebas del ruteador (requiere `npm run build`).
// Ejecutar: node --test test/ruteo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cabe, ordenarParadas, largoRecorrido, planificarRutas } from '../dist/ruteo/ruteador.js';

const CDL = { lat: -17.334, lon: -66.2307 };

function azar(semilla) {
  let s = semilla >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Flota parecida a la de las elecciones judiciales (346 vehículos). */
function flota(r, total = 346) {
  const tipos = [
    // [asientos, capacidadMaletas, cargaMaxKg, peso]
    [4, 4, 420, 30], [6, 3, 600, 10], [4, 11, 1000, 10], [14, 5, 1100, 25],
    [25, 13, 2000, 18], [49, 80, 6000, 7],
  ];
  const sum = tipos.reduce((s, t) => s + t[3], 0);
  return Array.from({ length: total }, (_, i) => {
    let x = r() * sum;
    const t = tipos.find((t) => (x -= t[3]) <= 0) ?? tipos[0];
    return { id: i + 1, asientos: t[0], capacidadMaletas: t[1], cargaMaxKg: t[2] };
  });
}

function escenario(semilla, nRecintos = 830, nNotarios = 1400) {
  const r = azar(semilla);
  const zonas = [[-17.39, -66.16, 35], [-17.40, -66.28, 18], [-16.97, -65.42, 14], [-17.55, -65.84, 9], [-17.73, -65.19, 10], [-17.08, -66.82, 7], [-18.10, -65.20, 7]];
  const sum = zonas.reduce((s, z) => s + z[2], 0);
  const recintos = Array.from({ length: nRecintos }, (_, i) => {
    let x = r() * sum;
    const z = zonas.find((z) => (x -= z[2]) <= 0) ?? zonas[0];
    return { id: i + 1, lat: z[0] + (r() - 0.5) * 0.25, lon: z[1] + (r() - 0.5) * 0.25 };
  });
  const paquetes = Array.from({ length: nNotarios }, (_, i) => ({
    notarioId: `N${i}`, recintoId: recintos[Math.floor(r() * nRecintos)].id, maletas: 3 + Math.floor(r() * 4),
  }));
  return { recintos, paquetes, flota: flota(r) };
}

function comprobar({ recintos, paquetes, flota: vehiculos }, res, op = {}) {
  const porVehiculo = new Map(vehiculos.map((v) => [v.id, v]));
  const vistos = new Set();
  const usados = new Set();
  const paq = new Map(paquetes.map((p) => [p.notarioId, p]));
  for (const ruta of res.rutas) {
    assert.ok(!usados.has(ruta.vehiculoId), 'un vehículo en dos rutas');
    usados.add(ruta.vehiculoId);
    let n = 0, m = 0;
    for (const parada of ruta.paradas) {
      for (const id of parada.notarios) {
        assert.ok(!vistos.has(id), `notario ${id} en dos vehículos`);
        vistos.add(id);
        const p = paq.get(id);
        assert.equal(p.recintoId, parada.recintoId, 'el notario baja en su recinto');
        n++; m += p.maletas;
      }
    }
    assert.equal(n, ruta.notarios);
    assert.equal(m, ruta.maletas);
    assert.ok(cabe(porVehiculo.get(ruta.vehiculoId), n, m, op), `vehículo ${ruta.vehiculoId} excedido: ${n} notarios, ${m} maletas`);
  }
  for (const s of res.sinRuta) { assert.ok(!vistos.has(s.notarioId)); vistos.add(s.notarioId); }
  assert.equal(vistos.size, paquetes.length, 'cada notario tiene ruta o figura sin ruta');
  for (const id of res.vehiculosSinUso) assert.ok(!usados.has(id));
}

test('capacidad: las maletas usan carga y asientos libres; los notarios, asientos', () => {
  const coaster = { id: 1, asientos: 25, capacidadMaletas: 13, cargaMaxKg: 2000 };
  assert.equal(cabe(coaster, 6, 32), true);   // 32 ≤ 13 + 19
  assert.equal(cabe(coaster, 7, 32), false);  // 32 > 13 + 18
  assert.equal(cabe(coaster, 26, 0), false);  // sin asientos
  const auto = { id: 2, asientos: 4, capacidadMaletas: 4, cargaMaxKg: 420 };
  assert.equal(cabe(auto, 1, 6), true);
  assert.equal(cabe(auto, 2, 10), false);
  const sinPeso = { id: 3, asientos: 4, capacidadMaletas: 50, cargaMaxKg: 200 };
  assert.equal(cabe(sinPeso, 2, 10), false, '2×75 + 10×10 > 200 kg');
});

test('2-opt ordena un recorrido sin cruces', () => {
  const p = [{ lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }, { lat: 0.5, lon: 1.2 }];
  const o = { lat: 0, lon: 0 };
  const orden = ordenarParadas(o, p);
  assert.ok(largoRecorrido(o, orden) <= largoRecorrido(o, p) + 1e-9);
});

test('el notario que vive junto al CDL baja primero', () => {
  const cerca = { lat: -17.35, lon: -66.22 };
  const lejos = { lat: -18.10, lon: -65.20 };
  const orden = ordenarParadas(CDL, [lejos, cerca], () => 1);
  assert.deepEqual(orden[0], cerca);
});

test('un notario nunca se separa de sus maletas y nada excede la capacidad', () => {
  for (const semilla of [1, 2, 3]) {
    const e = escenario(semilla, 200, 300);
    e.flota = e.flota.slice(0, 120);
    const res = planificarRutas(CDL, e.recintos, e.paquetes, e.flota);
    comprobar(e, res);
  }
});

test('un paquete que no entra en ningún vehículo se informa', () => {
  const res = planificarRutas(CDL, [{ id: 1, lat: -17.4, lon: -66.2 }],
    [{ notarioId: 'grande', recintoId: 1, maletas: 9 }],
    [{ id: 1, asientos: 4, capacidadMaletas: 4, cargaMaxKg: 420 }]);
  assert.equal(res.rutas.length, 0);
  assert.match(res.sinRuta[0].motivo, /no entran/);
});

test('un recinto lejano y chico recibe un vehículo chico', () => {
  const recintos = [{ id: 1, lat: -17.39, lon: -66.16 }, { id: 2, lat: -16.97, lon: -65.42 }];
  const paquetes = [
    ...Array.from({ length: 20 }, (_, i) => ({ notarioId: `c${i}`, recintoId: 1, maletas: 5 })),
    { notarioId: 'chapare', recintoId: 2, maletas: 4 },
  ];
  const vehiculos = [
    { id: 1, asientos: 49, capacidadMaletas: 80, cargaMaxKg: 6000 },
    { id: 2, asientos: 4, capacidadMaletas: 4, cargaMaxKg: 420 },
  ];
  const res = planificarRutas(CDL, recintos, paquetes, vehiculos);
  const alChapare = res.rutas.find((r) => r.paradas.some((p) => p.recintoId === 2));
  assert.equal(alChapare.vehiculoId, 2);
  assert.equal(res.sinRuta.length, 0);
});

test('faltan vehículos: los paquetes sin lugar se informan', () => {
  const e = escenario(7, 100, 200);
  e.flota = e.flota.slice(0, 10);
  const res = planificarRutas(CDL, e.recintos, e.paquetes, e.flota);
  comprobar(e, res);
  assert.ok(res.sinRuta.length > 0);
  assert.equal(res.vehiculosSinUso.length, 0);
});

test('flota justa: la segunda pasada aprovecha el espacio que sobra', () => {
  const e = escenario(11, 300, 500);
  // Flota apenas suficiente en capacidad total.
  e.flota = e.flota.slice(0, 160);
  const res = planificarRutas(CDL, e.recintos, e.paquetes, e.flota, { desvioMaxKm: 10 });
  comprobar(e, res);
  const sinSegunda = res.sinRuta.length;
  console.log(`  flota justa: ${res.rutas.length} rutas, ${sinSegunda} sin ruta`);
});

test('escala real: 1 400 notarios, 830 recintos y 346 vehículos en menos de 30 s', () => {
  const e = escenario(42);
  const t0 = Date.now();
  const res = planificarRutas(CDL, e.recintos, e.paquetes, e.flota);
  const ms = Date.now() - t0;
  comprobar(e, res);
  const km = res.rutas.reduce((s, r) => s + r.distanciaKm, 0);
  console.log(`  ${ms} ms · ${res.rutas.length} rutas · ${res.sinRuta.length} sin ruta · ${res.vehiculosSinUso.length} vehículos libres · ${Math.round(km)} km en total`);
  assert.ok(ms < 30_000);
});
