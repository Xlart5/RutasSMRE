import { createHmac, timingSafeEqual } from 'crypto';

const EMISOR = 'smre-grafana';
const AUDIENCIA = 'smre-grafana';

export type SesionGrafana = {
  usuario: string;
  rol: 'Admin' | 'Viewer';
};

/**
 * Verifica el token de sesión que emite la API para el proxy de Grafana.
 * Es independiente del access token de Keycloak: solo autoriza a pintar los
 * tableros dentro del panel.
 */
export function verificarSesionGrafana(
  token?: string | null,
): SesionGrafana | null {
  const secreto = process.env.GRAFANA_PROXY_SECRET;
  if (!token || !secreto) return null;

  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [cabecera, cuerpo, firma] = partes;

  const esperada = createHmac('sha256', secreto)
    .update(`${cabecera}.${cuerpo}`)
    .digest();
  let recibida: Buffer;
  try {
    recibida = Buffer.from(firma, 'base64url');
  } catch {
    return null;
  }
  if (
    esperada.length !== recibida.length ||
    !timingSafeEqual(esperada, recibida)
  ) {
    return null;
  }

  let payload: any;
  try {
    payload = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (payload.iss !== EMISOR || payload.aud !== AUDIENCIA) return null;
  if (!payload.exp || payload.exp * 1000 <= Date.now()) return null;

  const roles: string[] = payload.realm_access?.roles ?? [];
  if (!roles.includes('admin') && !roles.includes('monitor')) return null;

  return {
    usuario: String(payload.preferred_username || payload.sub || 'smre'),
    rol: roles.includes('admin') ? 'Admin' : 'Viewer',
  };
}
