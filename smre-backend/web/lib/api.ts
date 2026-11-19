import { cerrarSesion, token } from './auth';

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

/**
 * fetch autenticado: agrega el Bearer token y, ante un 401, cierra la sesión
 * y redirige al login.
 */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const t = token();
  if (t) headers.set('Authorization', `Bearer ${t}`);

  const resp = await fetch(`${API_URL}${path}`, { ...init, headers });

  if (resp.status === 401 && typeof window !== 'undefined') {
    cerrarSesion();
    if (!window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
  }

  return resp;
}
