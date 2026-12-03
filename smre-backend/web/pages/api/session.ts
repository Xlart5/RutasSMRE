import type { NextApiRequest, NextApiResponse } from 'next';

const API_INTERNAL =
  process.env.API_INTERNAL_URL ||
  (process.env.NODE_ENV === 'production'
    ? 'http://api:3000'
    : 'http://localhost:3000');

const COOKIE = 'smre_grafana';

function cookie(valor: string, maxAge: number): string {
  const seguro = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${seguro}`;
}

/**
 * Crea la sesión de Grafana a partir del access token de Keycloak que ya tiene
 * el panel. La cookie es HttpOnly y solo la usa el proxy /grafana-app.
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', cookie('', 0));
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, DELETE');
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const accessToken = String(req.body?.accessToken || '').trim();
  if (!accessToken) {
    return res.status(400).json({ error: 'accessToken requerido' });
  }

  try {
    const r = await fetch(`${API_INTERNAL}/auth/grafana-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!r.ok) {
      return res
        .status(r.status === 401 || r.status === 403 ? 401 : 502)
        .json({ error: 'No autorizado para la analítica' });
    }
    const { token, expiraEn } = (await r.json()) as {
      token: string;
      expiraEn: number;
    };
    if (!token) {
      return res.status(502).json({ error: 'Token de analítica inválido' });
    }
    const maxAge = Math.max(
      60,
      Math.floor((Number(expiraEn) - Date.now()) / 1000),
    );
    res.setHeader('Set-Cookie', cookie(token, maxAge));
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ error: 'API no disponible' });
  }
}
