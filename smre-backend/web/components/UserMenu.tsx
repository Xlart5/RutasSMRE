import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { cerrarSesion, cerrarSesionCompleta, claims, token } from '../lib/auth';

function IconOut() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M10 8l-4 4 4 4M6 12h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type Props = { variant?: 'header' | 'drawer' };

export default function UserMenu({ variant = 'header' }: Props) {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [perfil, setPerfil] = useState<any>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const t = token();
    setAccessToken(t);
    if (!t) return;

    let cancelado = false;
    apiFetch('/auth/perfil')
      .then(async (r) => {
        if (!r.ok) throw new Error('sesión inválida');
        return r.json();
      })
      .then((p) => {
        if (!cancelado) setPerfil(p);
      })
      .catch(() => {
        if (!cancelado) {
          setError(true);
          cerrarSesion();
          setAccessToken(null);
        }
      });

    return () => {
      cancelado = true;
    };
  }, []);

  if (!accessToken) {
    return (
      <Link
        href="/login"
        className={
          variant === 'header'
            ? 'btn btn-gold btn-sm'
            : 'btn btn-primary btn-block'
        }
      >
        Ingresar
      </Link>
    );
  }

  const c = claims();
  const nombre: string = perfil?.usuario || c?.preferred_username || 'usuario';
  const roles: string[] = perfil?.roles || c?.realm_access?.roles || [];
  const rolesVisibles = roles.filter((r) => r === 'admin' || r === 'monitor');
  const iniciales = nombre
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s: string) => s[0]?.toUpperCase())
    .join('');

  return (
    <div
      className={`user-chip ${variant === 'drawer' ? 'is-drawer' : ''}`}
      title={`${nombre}${rolesVisibles.length ? ` · ${rolesVisibles.join(' · ')}` : ''}`}
    >
      <span className="avatar" aria-hidden="true">
        {iniciales || 'U'}
        <span className={`avatar__dot ${error ? 'is-error' : ''}`} />
      </span>
      <span className="user-meta">
        <span className="user-name">{nombre}</span>
        <span className="user-role">
          {rolesVisibles.length ? rolesVisibles.join(' · ') : 'sin rol'}
        </span>
      </span>
      <button
        type="button"
        className="user-out"
        onClick={() => cerrarSesionCompleta()}
        title="Cerrar sesión"
        aria-label="Cerrar sesión"
      >
        <IconOut />
      </button>
    </div>
  );
}
