// Pruebas del cálculo de capacidad de maletas (requiere `npm run build`).
// Ejecutar: node --test test/capacidad.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capacidadMaletas } from '../dist/ugle/capacidad.js';

const cfg = { maleta: [60, 45, 35], pesoMaletaKg: 10, aprovechamiento: 0.85, pesoPersonaKg: 75 };

test('por volumen: maletero de 470 L lleva 4 maletas de 94,5 L', () => {
  const c = capacidadMaletas({ asientos: 4, volumen_carga_l: 470, carga_max_kg: 420 }, cfg);
  assert.equal(c.porVolumen, 4);
  assert.equal(c.maletas, 4);
});

test('el peso con todos los asientos ocupados es informativo: no limita', () => {
  const c = capacidadMaletas({ asientos: 14, volumen_carga_l: 2000, carga_max_kg: 1100 }, cfg);
  assert.equal(c.porPeso, 5);
  assert.equal(c.maletas, 17);
});

test('la maleta debe caber girándola en el espacio de carga', () => {
  const cabe = capacidadMaletas({ asientos: 4, volumen_carga_l: 300, carga_largo_cm: 40, carga_ancho_cm: 100, carga_alto_cm: 70 }, cfg);
  assert.equal(cabe.cabeMaleta, true);
  const noCabe = capacidadMaletas({ asientos: 4, volumen_carga_l: 300, carga_largo_cm: 100, carga_ancho_cm: 100, carga_alto_cm: 30 }, cfg);
  assert.equal(noCabe.cabeMaleta, false);
  assert.equal(noCabe.maletas, 0);
});

test('la capacidad registrada por la UGLE manda sobre la estimación', () => {
  const c = capacidadMaletas({ asientos: 25, volumen_carga_l: 1500, carga_max_kg: 2000, capacidad_maletas: '30' }, cfg);
  assert.equal(c.maletas, 30);
  assert.equal(c.manual, true);
});

test('sin carga máxima solo cuenta el volumen', () => {
  const c = capacidadMaletas({ asientos: 20, volumen_carga_l: 900 }, cfg);
  assert.equal(c.porPeso, null);
  assert.equal(c.maletas, 8);
});
