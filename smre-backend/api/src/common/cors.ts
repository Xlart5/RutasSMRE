/**
 * Orígenes permitidos para CORS.
 *
 * El panel web se sirve desde smre.site (o localhost en desarrollo). Las apps
 * Android son clientes nativos y no envían cabecera Origin, por lo que no se
 * ven afectadas por esta lista.
 */
export function origenesPermitidos(): string[] {
  const configurados = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origen) => origen.trim())
    .filter(Boolean);

  const base = configurados.length
    ? configurados
    : [
        'http://localhost:3000',
        'http://localhost:3001',
        'http://127.0.0.1:3000',
        'https://smre.site',
        'https://www.smre.site',
      ];

  return Array.from(new Set(base));
}

export function origenPermitido(origin?: string): boolean {
  // Sin Origin: apps nativas, curl o llamadas servidor a servidor.
  if (!origin) return true;

  // Lista explícita: ya no se acepta cualquier subdominio *.smre.site.
  // Si se añade otro panel/subdominio, declararlo en CORS_ORIGINS.
  return origenesPermitidos().includes(origin);
}
