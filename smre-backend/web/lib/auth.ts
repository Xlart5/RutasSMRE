const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export type AuthConfig = {
  enabled: boolean;
  url: string;
  realm: string;
  clientId: string;
};

const TOKEN_KEY = 'smre_access_token';
const ID_TOKEN_KEY = 'smre_id_token';
const REFRESH_KEY = 'smre_refresh_token';
const VERIFIER_KEY = 'smre_pkce_verifier';

export async function getAuthConfig(): Promise<AuthConfig> {
  try {
    const r = await fetch(`${API_URL}/auth/config`);
    if (r.ok) {
      const cfg = (await r.json()) as AuthConfig;
      if (cfg && cfg.url && cfg.realm && cfg.clientId) return cfg;
    }
  } catch {
    /* usa valores por defecto */
  }
  return {
    enabled: true,
    url: 'http://localhost:8080',
    realm: 'smre',
    clientId: 'smre-web',
  };
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function randomVerifier(): string {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

async function sha256(text: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

/** Redirige al formulario de login de Keycloak (Authorization Code + PKCE). */
export async function iniciarLogin(): Promise<void> {
  const cfg = await getAuthConfig();
  const verifier = randomVerifier();
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  const challenge = base64url(await sha256(verifier));

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: `${window.location.origin}/callback`,
    response_type: 'code',
    scope: 'openid profile email',
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  window.location.href = `${cfg.url}/realms/${cfg.realm}/protocol/openid-connect/auth?${params.toString()}`;
}

// Evita canjear dos veces el mismo código (StrictMode / doble efecto).
let intercambioEnCurso: Promise<{ ok: boolean; error?: string }> | null = null;

/** Canjea el código de autorización por tokens (una sola vez). */
export function completarLogin(): Promise<{ ok: boolean; error?: string }> {
  if (!intercambioEnCurso) {
    intercambioEnCurso = canjearCodigo();
  }
  return intercambioEnCurso;
}

async function canjearCodigo(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  if (error) {
    return {
      ok: false,
      error: params.get('error_description') || error,
    };
  }

  const code = params.get('code');
  if (!code) {
    return { ok: false, error: 'Código de autorización ausente' };
  }

  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  if (!verifier) {
    return {
      ok: false,
      error: 'No se encontró el verificador PKCE (sesión expirada)',
    };
  }

  const cfg = await getAuthConfig();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: cfg.clientId,
    code,
    redirect_uri: `${window.location.origin}/callback`,
    code_verifier: verifier,
  });

  try {
    const r = await fetch(
      `${cfg.url}/realms/${cfg.realm}/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
    );
    if (!r.ok) {
      const text = await r.text();
      return { ok: false, error: `Token (${r.status}): ${text.slice(0, 160)}` };
    }
    const tok = await r.json();
    localStorage.setItem(TOKEN_KEY, tok.access_token);
    if (tok.id_token) localStorage.setItem(ID_TOKEN_KEY, tok.id_token);
    if (tok.refresh_token) localStorage.setItem(REFRESH_KEY, tok.refresh_token);
    sessionStorage.removeItem(VERIFIER_KEY);
    await guardarSesionGrafana();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Error de red al canjear el código' };
  }
}

export function token(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Crea/renueva la cookie HttpOnly que usa el proxy de Grafana. No cambia el
 * login del panel: reutiliza el mismo access token de Keycloak.
 */
export async function guardarSesionGrafana(): Promise<void> {
  if (typeof window === 'undefined') return;
  const t = token();
  if (!t) return;
  try {
    await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: t }),
    });
  } catch {
    /* la analítica mostrará su propio aviso si no hay sesión */
  }
}

/** Renueva el access token con el refresh token antes de que caduque. */
export async function refrescarToken(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  let refresh: string | null = null;
  try {
    refresh = localStorage.getItem(REFRESH_KEY);
  } catch {
    return false;
  }
  if (!refresh) return false;

  const cfg = await getAuthConfig();
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: cfg.clientId,
    refresh_token: refresh,
  });

  try {
    const r = await fetch(
      `${cfg.url}/realms/${cfg.realm}/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
    );
    if (!r.ok) return false;
    const tok = await r.json();
    if (!tok.access_token) return false;
    localStorage.setItem(TOKEN_KEY, tok.access_token);
    if (tok.id_token) localStorage.setItem(ID_TOKEN_KEY, tok.id_token);
    if (tok.refresh_token) localStorage.setItem(REFRESH_KEY, tok.refresh_token);
    await guardarSesionGrafana();
    return true;
  } catch {
    return false;
  }
}

/** Indica si el access token caduca dentro del margen indicado. */
export function tokenExpiraPronto(margenMs = 60_000): boolean {
  const c = claims();
  if (!c?.exp) return false;
  return c.exp * 1000 - Date.now() < margenMs;
}

/** Decodifica las claims del access token (sin validar firma: la valida la API). */
export function claims(): any | null {
  const t = token();
  if (!t) return null;
  try {
    const p = t.split('.')[1];
    const pad = p.length % 4 === 0 ? '' : '='.repeat(4 - (p.length % 4));
    return JSON.parse(
      atob(p.replace(/-/g, '+').replace(/_/g, '/') + pad),
    );
  } catch {
    return null;
  }
}

export function cerrarSesion(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ID_TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
  } catch {
    /* noop */
  }
  if (typeof window !== 'undefined') {
    // Borra la cookie de la analítica; keepalive evita perderla al navegar.
    void fetch('/api/session', { method: 'DELETE', keepalive: true }).catch(
      () => undefined,
    );
  }
}

/** Cierra la sesión local y también la sesión SSO de Keycloak (logout OIDC). */
export async function cerrarSesionCompleta(): Promise<void> {
  let idToken: string | null = null;
  try {
    idToken = localStorage.getItem(ID_TOKEN_KEY);
  } catch {
    /* noop */
  }

  const cfg = await getAuthConfig();
  cerrarSesion();

  if (idToken) {
    const params = new URLSearchParams({
      id_token_hint: idToken,
      post_logout_redirect_uri: `${window.location.origin}/login`,
      client_id: cfg.clientId,
    });
    window.location.href = `${cfg.url}/realms/${cfg.realm}/protocol/openid-connect/logout?${params.toString()}`;
  } else {
    window.location.href = '/login';
  }
}
