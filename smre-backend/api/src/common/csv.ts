/**
 * Celda de CSV segura para abrir en Excel o LibreOffice.
 *
 * - Un texto que empieza con =, +, -, @, tabulador o retorno se interpreta como
 *   fórmula al abrir el archivo (por ejemplo, un nombre «=HYPERLINK(...)»). Se
 *   le antepone un apóstrofo para que se muestre como texto.
 * - Los números negativos (latitudes y longitudes de Bolivia) no se tocan.
 * - Si la celda tiene el separador, comillas o saltos de línea, va entre comillas.
 */
export function celdaCsv(v: unknown, separador = ';'): string {
  if (v === null || v === undefined) return '';
  let t = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = `'${t}`;
  const especiales = new RegExp(`[${separador === ',' ? ',' : ';'}"\\n\\r]`);
  return especiales.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
