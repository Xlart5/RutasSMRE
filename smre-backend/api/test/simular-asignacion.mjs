// Siembra datos SIMULADOS para probar la asignación (solo entornos de prueba).
// - 1 400 notarios con CI "SIM-xxxx" y domicilio cerca de recintos reales.
// - Cantidad de mesas por recinto (num_mesas) aleatoria, ~6 000 en total.
// Uso: SMRE_BASE_URL=http://localhost:3999 [SMRE_TOKEN=...] node test/simular-asignacion.mjs
const BASE = process.env.SMRE_BASE_URL || 'http://localhost:3000';
const TOKEN = process.env.SMRE_TOKEN;
const N_NOTARIOS = Number(process.env.SIM_NOTARIOS || 1400);

const h = { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) };
const api = async (m, p, b) => {
  const r = await fetch(BASE + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${m} ${p} → ${r.status} ${JSON.stringify(j)}`);
  return j;
};
let s = 20261203;
const azar = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);

const recintos = [];
for (let page = 1; ; page++) {
  const j = await api('GET', `/recintos?limit=200&page=${page}`);
  recintos.push(...j.items.filter((r) => r.latitud != null && r.estado_verificacion !== 'depurado'));
  if (page * 200 >= j.total) break;
}
// Mesas: más en la ciudad, menos en el área rural.
const urbano = new Set(['Cercado', 'Quillacollo']);
const filasMesas = recintos.map((r) => ({
  codigo: r.codigo,
  mesas: urbano.has(r.provincia) ? 4 + Math.floor(azar() * 14) : 1 + Math.floor(azar() * 9),
}));
const totalMesas = filasMesas.reduce((a, f) => a + f.mesas, 0);
const im = await api('POST', '/asignacion/mesas/importar', { filas: filasMesas });
console.log(`Mesas declaradas: ${totalMesas} en ${im.actualizados} recintos (${im.errores.length} errores)`);

// Domicilios: se elige un recinto al azar ponderado por sus mesas y se
// desplaza el punto unos km (la gente vive cerca de donde vota).
const pesos = filasMesas.map((f) => f.mesas);
const suma = pesos.reduce((a, b) => a + b, 0);
const elegir = () => {
  let x = azar() * suma;
  for (let i = 0; i < pesos.length; i++) if ((x -= pesos[i]) <= 0) return recintos[i];
  return recintos[0];
};
const filas = Array.from({ length: N_NOTARIOS }, (_, i) => {
  const r = elegir();
  return {
    ci: `SIM-${String(i + 1).padStart(4, '0')}`,
    nombres: `Notario ${i + 1}`,
    apellidos: 'Simulado',
    telefono: `7${String(1000000 + i).slice(-7)}`,
    domicilioLat: Math.max(-18.5, Math.min(-16.1, Number(r.latitud) + (azar() - 0.5) * 0.06)),
    domicilioLon: Math.max(-67.5, Math.min(-64.0, Number(r.longitud) + (azar() - 0.5) * 0.06)),
    provincia: r.provincia,
    municipio: r.municipio,
  };
});
let creados = 0;
for (let i = 0; i < filas.length; i += 300) {
  const j = await api('POST', '/notarios/importar', { filas: filas.slice(i, i + 300), filaInicial: i + 2 });
  creados += j.creados + j.actualizados;
  if (j.errores.length) console.log('Errores:', j.errores.slice(0, 3));
}
console.log(`Notarios simulados: ${creados}`);
