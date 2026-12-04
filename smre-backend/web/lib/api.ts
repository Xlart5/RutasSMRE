import {
  cerrarSesion,
  refrescarToken,
  token,
  tokenExpiraPronto,
} from './auth';
import { demoActivo, respuestaDemo } from './demo';

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

/**
 * fetch autenticado: agrega el Bearer token, lo renueva si está por caducar y,
 * ante un 401, reintenta una vez. Si la renovación falla, cierra la sesión.
 */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  // Modo demo: se responde en el navegador y nada se guarda en el servidor.
  if (typeof window !== 'undefined' && demoActivo()) {
    return respuestaDemo(path, init, (p) => fetchReal(p));
  }
  return fetchReal(path, init);
}

async function fetchReal(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  if (typeof window !== 'undefined' && tokenExpiraPronto()) {
    await refrescarToken();
  }

  const ejecutar = async (): Promise<Response> => {
    const headers = new Headers(init.headers);
    const t = token();
    if (t) headers.set('Authorization', `Bearer ${t}`);
    return fetch(`${API_URL}${path}`, { ...init, headers });
  };

  let resp = await ejecutar();

  if (resp.status === 401 && typeof window !== 'undefined') {
    const renovado = await refrescarToken();
    if (renovado) resp = await ejecutar();
  }

  if (resp.status === 401 && typeof window !== 'undefined') {
    cerrarSesion();
    if (!window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
  }

  return resp;
}
