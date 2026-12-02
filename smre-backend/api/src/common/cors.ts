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
      ];

  return Array.from(new Set(base));
}

export function origenPermitido(origin?: string): boolean {
  // Sin Origin: apps nativas, curl o llamadas servidor a servidor.
  if (!origin) return true;

  if (origenesPermitidos().includes(origin)) return true;

  try {
    const host = new URL(origin).hostname;
    return host === 'smre.site' || host.endsWith('.smre.site');
  } catch {
    return false;
  }
}
