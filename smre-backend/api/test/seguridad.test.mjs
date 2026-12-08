// Pruebas de las correcciones de la auditoría del 7/12/2026 que no necesitan
// base de datos (correr después de `npm run build`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  codigoCoincide,
  generarCodigoActivacion,
  hashCodigo,
  normalizarCodigo,
} from '../dist/notarios/activacion.js';
import { RegistrarDispositivoDto } from '../dist/dispositivos/dto/registrar-dispositivo.dto.js';
import { CrearAlertaDto } from '../dist/alertas/dto/crear-alerta.dto.js';
import { MaletasService } from '../dist/maletas/maletas.service.js';

const SECRETO = 'secreto-de-prueba';

test('H-02: el código tiene formato XXXX-XXXX sin caracteres ambiguos y no se repite', () => {
  const vistos = new Set();
  for (let i = 0; i < 2000; i++) {
    const c = generarCodigoActivacion();
    assert.match(c, /^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
    vistos.add(c);
  }
  assert.equal(vistos.size, 2000);
});

test('H-02: el código se compara sin importar guiones, espacios ni mayúsculas', () => {
  const hash = hashCodigo('1234567', 'K7M2-PX9Q', SECRETO);
  assert.equal(normalizarCodigo(' k7m2 px9q '), 'K7M2PX9Q');
  assert.ok(codigoCoincide('1234567', 'k7m2px9q', hash, SECRETO));
  assert.ok(codigoCoincide('1234567', 'K7M2 - PX9Q', hash, SECRETO));
});

test('H-02: el código no sirve con otro CI, otro secreto, ni si no hay código', () => {
  const hash = hashCodigo('1234567', 'K7M2-PX9Q', SECRETO);
  assert.equal(codigoCoincide('7654321', 'K7M2-PX9Q', hash, SECRETO), false);
  assert.equal(codigoCoincide('1234567', 'K7M2-PX9Q', hash, 'otro'), false);
  assert.equal(codigoCoincide('1234567', 'K7M2-PX9R', hash, SECRETO), false);
  assert.equal(codigoCoincide('1234567', 'K7M2', hash, SECRETO), false);
  assert.equal(codigoCoincide('1234567', 'K7M2-PX9Q', null, SECRETO), false);
});

const registro = (extra) =>
  plainToInstance(RegistrarDispositivoDto, {
    imei: '12345678901',
    nombre: 'Juan Pérez',
    cargo: 'Notario',
    carnet: '1234567',
    circunscripcion: 1,
    municipio: 'Cercado',
    provincia: 'Cercado',
    choferId: '00000000-0000-3000-8000-000000000000',
    fingerprint: 'abcdefgh12345678',
    ...extra,
  });

test('H-01: el registro rechaza nombres y datos con etiquetas HTML', () => {
  for (const campo of ['nombre', 'municipio', 'apellidos', 'domicilioDireccion']) {
    const errores = validateSync(registro({ [campo]: '<img src=x onerror="alert(1)">' }));
    assert.ok(errores.some((e) => e.property === campo), `${campo} debería rechazarse`);
  }
  assert.deepEqual(validateSync(registro({ nombre: "María D'Arc Ñuflo" })).map((e) => e.property), []);
});

test('H-01: las alertas aceptan "<" y ">" sueltos pero no etiquetas', () => {
  const alerta = (mensaje) =>
    plainToInstance(CrearAlertaDto, {
      choferId: '00000000-0000-3000-8000-000000000000',
      tipo: 'SOS',
      mensaje,
    });
  assert.ok(!validateSync(alerta('Velocidad > 80 km/h y < 100')).some((e) => e.property === 'mensaje'));
  assert.ok(validateSync(alerta('<script>alert(1)</script>')).some((e) => e.property === 'mensaje'));
});

test('H-04: el alta de maletas exige el QR firmado; la búsqueda acepta el código escrito', () => {
  process.env.QR_SECRET = SECRETO;
  const s = Object.create(MaletasService.prototype);
  const firmado = s.payloadQr('SMRE-MAL-2026-ABCD1234');
  assert.equal(s.codigoDesdePayload(firmado, false), 'SMRE-MAL-2026-ABCD1234');
  assert.equal(s.codigoDesdePayload('MALETA-INVENTADA-001', false), null);
  assert.equal(s.codigoDesdePayload('SMRE1|SMRE-MAL-2026-ABCD1234|000000000000000000000000', false), null);
  assert.equal(s.codigoDesdePayload('SMRE-MAL-2026-ABCD1234'), 'SMRE-MAL-2026-ABCD1234');
});

// ---------------------------------------------------------------- 8/12/2026
import { celdaCsv } from '../dist/common/csv.js';
import { ANTIGUEDAD_MAX_MALETA_MS, validarHora } from '../dist/common/hora.js';
import { firmaValida } from '../dist/maletas/maletas.service.js';
import { PuntoGpsDto } from '../dist/gps/dto/punto-gps.dto.js';

test('H-07: las celdas CSV que empiezan como fórmula se muestran como texto', () => {
  assert.equal(celdaCsv('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(celdaCsv('+591 700'), "'+591 700");
  assert.equal(celdaCsv('@SUMA'), "'@SUMA");
  assert.equal(celdaCsv('-cmd'), "'-cmd");
  // Las coordenadas negativas siguen siendo números.
  assert.equal(celdaCsv(-17.3935), '-17.3935');
  assert.equal(celdaCsv('-66.157'), '-66.157');
  assert.equal(celdaCsv('Juan; Pérez'), '"Juan; Pérez"');
  assert.equal(celdaCsv('a,b', ','), '"a,b"');
  assert.equal(celdaCsv(null), '');
});

test('H-10: un escaneo de maleta de más de 24 horas no se acepta con la hora del celular', () => {
  const ahora = Date.parse('2026-12-08T12:00:00Z');
  const hace2h = new Date(ahora - 2 * 3600_000).toISOString();
  const hace2d = new Date(ahora - 48 * 3600_000).toISOString();
  assert.equal(validarHora(hace2h, 0, ahora, ANTIGUEDAD_MAX_MALETA_MS).ok, true);
  const v = validarHora(hace2d, 0, ahora, ANTIGUEDAD_MAX_MALETA_MS);
  assert.equal(v.ok, false);
  assert.equal(v.motivo, 'hora_antigua');
  // El GPS sigue aceptando hasta 7 días.
  assert.equal(validarHora(hace2d, 0, ahora).ok, true);
});

test('H-11: una foto con MIME de imagen pero contenido HTML se rechaza', () => {
  const html = Buffer.from('<html><script>alert(1)</script></html>');
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
  assert.equal(firmaValida(html, 'image/jpeg'), false);
  assert.equal(firmaValida(jpg, 'image/jpeg'), true);
});

test('H-09: el punto GPS acepta la marca de ubicación simulada', () => {
  const base = {
    eventId: '0b5b1f2e-6a0b-4d1e-9b0a-1c2d3e4f5a6b',
    choferId: '1b5b1f2e-6a0b-4d1e-9b0a-1c2d3e4f5a6b',
    latitud: -17.39,
    longitud: -66.15,
    timestampEvento: '2026-12-08T12:00:00Z',
  };
  assert.equal(validateSync(plainToInstance(PuntoGpsDto, { ...base, simulado: true })).length, 0);
  assert.ok(validateSync(plainToInstance(PuntoGpsDto, { ...base, simulado: 'si' })).length > 0);
});
