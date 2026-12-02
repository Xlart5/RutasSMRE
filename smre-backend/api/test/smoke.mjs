import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.SMRE_BASE_URL || 'http://localhost:3000';

test('health responde y confirma la base de datos', async () => {
  const r = await fetch(`${BASE}/health`);
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.database, 'ok');
});

test('los endpoints internos exigen autenticación', async () => {
  for (const ruta of ['/gps/historial', '/maletas', '/rutas/activas', '/alertas']) {
    const r = await fetch(`${BASE}${ruta}`);
    assert.equal(r.status, 401, `${ruta} debería responder 401 sin token`);
  }
});

test('CORS acepta el panel y rechaza orígenes ajenos', async () => {
  const permitido = await fetch(`${BASE}/gps/historial`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://smre.site',
      'Access-Control-Request-Method': 'GET',
    },
  });
  assert.equal(
    permitido.headers.get('access-control-allow-origin'),
    'https://smre.site',
  );

  const ajeno = await fetch(`${BASE}/gps/historial`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'GET',
    },
  });
  assert.equal(ajeno.headers.get('access-control-allow-origin'), null);
});

test('el lote GPS rechaza payloads sin autenticación', async () => {
  const r = await fetch(`${BASE}/gps/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ puntos: [] }),
  });
  assert.equal(r.status, 401);
});

test('el registro de dispositivo no acepta un choferId inventado', async () => {
  const r = await fetch(`${BASE}/dispositivos/registrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imei: '123456789012345',
      nombre: 'Prueba Auditoria',
      cargo: 'Responsable',
      carnet: '1234567',
      circunscripcion: 1,
      municipio: 'Cercado',
      provincia: 'Cercado',
      choferId: '11111111-1111-4111-8111-111111111111',
      fingerprint: 'auditoria',
    }),
  });
  assert.equal(r.status, 400);
});

test('las cabeceras de seguridad básicas están presentes', async () => {
  const r = await fetch(`${BASE}/health`);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-powered-by'), null);
});
