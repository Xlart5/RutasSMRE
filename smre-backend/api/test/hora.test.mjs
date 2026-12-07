// Pruebas de la corrección de hora de los celulares (requiere `npm run build`).
// Ejecutar: node --test test/hora.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desfaseReloj, validarHora } from '../dist/common/hora.js';

const AHORA = Date.parse('2026-12-06T12:00:00Z');
const MIN = 60_000;
const req = (ms) => ({ headers: { 'x-hora-dispositivo': String(ms) } });

test('sin cabecera o con hora inválida no hay desfase', () => {
  assert.equal(desfaseReloj({ headers: {} }, AHORA), 0);
  assert.equal(desfaseReloj(req('abc'), AHORA), 0);
  assert.equal(desfaseReloj(undefined, AHORA), 0);
});

test('un desfase pequeño (latencia, subida de fotos) se ignora', () => {
  assert.equal(desfaseReloj(req(AHORA - 90_000), AHORA), 0);
  assert.equal(desfaseReloj(req(AHORA + 60_000), AHORA), 0);
});

test('reloj atrasado o adelantado: desfase = servidor − celular', () => {
  assert.equal(desfaseReloj(req(AHORA - 3 * 60 * MIN), AHORA), 3 * 60 * MIN);
  assert.equal(desfaseReloj(req(AHORA + 25 * 60 * MIN), AHORA), -25 * 60 * MIN);
});

test('escaneo sin señal: conserva la hora real del celular', () => {
  const escaneo = AHORA - 8 * 60 * MIN; // escaneado a las 04:00, enviado a las 12:00
  const v = validarHora(String(escaneo), 0, AHORA);
  assert.equal(v.ok, true);
  assert.equal(v.hora.getTime(), escaneo);
  assert.equal(v.corregida, false);
});

test('celular con el reloj adelantado un día: la hora se corrige', () => {
  const desfase = desfaseReloj(req(AHORA + 24 * 60 * MIN), AHORA); // -24 h
  const capturado = AHORA + 24 * 60 * MIN - 10 * MIN; // hace 10 min según el celular
  const v = validarHora(capturado, desfase, AHORA);
  assert.equal(v.ok, true);
  assert.equal(v.hora.getTime(), AHORA - 10 * MIN);
  assert.equal(v.corregida, true);
});

test('acepta ISO 8601 y milisegundos', () => {
  assert.equal(validarHora('2026-12-06T11:30:00Z', 0, AHORA).ok, true);
  assert.equal(validarHora(AHORA - MIN, 0, AHORA).ok, true);
});

test('descarta horas imposibles', () => {
  assert.equal(validarHora(AHORA + 10 * MIN, 0, AHORA).motivo, 'hora_futura');
  assert.equal(validarHora(AHORA - 8 * 24 * 60 * MIN, 0, AHORA).motivo, 'hora_antigua');
  assert.equal(validarHora('ayer', 0, AHORA).motivo, 'hora_invalida');
  assert.equal(validarHora(null, 0, AHORA).motivo, 'hora_invalida');
});
