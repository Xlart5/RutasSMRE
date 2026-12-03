// Siembra una flota SIMULADA de la UGLE (solo entornos de prueba): 346
// vehículos con placas "NNNNSIM" y la mezcla aproximada de las elecciones
// judiciales (autos, vagonetas, camionetas, minibuses, micros y buses).
// Uso: SMRE_BASE_URL=http://localhost:3999 [SMRE_TOKEN=...] node test/simular-flota.mjs
const BASE = process.env.SMRE_BASE_URL || 'http://localhost:3000';
const TOKEN = process.env.SMRE_TOKEN;
const TOTAL = Number(process.env.SIM_VEHICULOS || 346);
const h = { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) };

const MEZCLA = [
  ['Toyota Corolla', 40], ['Toyota Probox', 30], ['Suzuki Swift', 15],
  ['Toyota Noah', 25], ['Suzuki APV', 15],
  ['Toyota Hilux Doble Cabina', 30], ['Mitsubishi L200 Doble Cabina', 15],
  ['Toyota Hiace Commuter (H200)', 70], ['Nissan Urvan NV350', 20],
  ['Toyota Coaster', 45], ['Nissan Civilian', 20], ['Mitsubishi Fuso Rosa', 6],
  ['Yutong ZK6122H9', 8], ['Mercedes-Benz OF-1721 Urbano', 7],
];
const suma = MEZCLA.reduce((s, m) => s + m[1], 0);
const cdl = (await (await fetch(`${BASE}/maletas/cdl`, { headers: h })).json())[0]?.codigo;
const filas = [];
let i = 0;
for (const [modelo, peso] of MEZCLA) {
  const n = Math.round((peso / suma) * TOTAL);
  for (let k = 0; k < n && filas.length < TOTAL; k++, i++) {
    filas.push({ placa: `${String(1000 + i)}SIM`, modelo, chofer: `Chofer ${i + 1}`, telefono: `6${String(1000000 + i).slice(-7)}`, cdl });
  }
}
const r = await fetch(`${BASE}/ugle/vehiculos/importar`, { method: 'POST', headers: h, body: JSON.stringify({ filas }) });
const j = await r.json();
console.log(`Vehículos simulados: ${j.creados} (${j.errores?.length ?? '?'} errores)`, j.errores?.slice(0, 3) ?? j);
