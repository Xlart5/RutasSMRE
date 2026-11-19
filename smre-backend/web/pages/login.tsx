import Link from 'next/link';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { cerrarSesionCompleta, claims, iniciarLogin, token } from '../lib/auth';

export default function Login() {
  const [usuario, setUsuario] = useState<any>(null);
  const escenaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (token()) setUsuario(claims());
  }, []);

  const mover = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = escenaRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--mx', x.toFixed(3));
    el.style.setProperty('--my', y.toFixed(3));
  };

  return (
    <div className="auth">
      <div className="auth__left" onMouseMove={mover}>
        <div className="hero3d">
          <div className="hero3d__glow" />
          <div className="hero3d__tilt" ref={escenaRef}>
            <div className="hero3d__scene">
              <div className="hero3d__floor" />

              <svg className="hero3d__route" viewBox="0 0 600 420" aria-hidden="true">
                <defs>
                  <linearGradient id="smreRouteGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#22d3ee" />
                    <stop offset="0.55" stopColor="#2a56a0" />
                    <stop offset="1" stopColor="#e0bd52" />
                  </linearGradient>
                </defs>
                <path d="M40 330 C 120 300, 140 210, 210 200 S 320 260, 370 200 S 470 120, 560 96" />
                <path d="M70 120 C 140 90, 190 160, 260 140 S 380 60, 470 110" opacity=".45" />
              </svg>

              <span className="h3-node" style={{ left: '8%', top: '76%' }} />
              <span className="h3-node" style={{ left: '35%', top: '46%' }} />
              <span className="h3-node h3-node--gold" style={{ left: '61%', top: '45%' }} />
              <span className="h3-node" style={{ left: '89%', top: '21%' }} />

              <span className="h3-ring" style={{ width: 460, height: 460, left: '12%', top: '8%' }} />
              <span className="h3-ring h3-ring--gold" style={{ width: 620, height: 620, left: '2%', top: '-6%' }} />

              <div className="h3-card" style={{ left: '14%', top: '30%', width: 132 }}>
                <div className="h3-card__label">Puntos GPS</div>
                <div className="h3-card__value">1 284</div>
                <div className="h3-card__hint">cada 0,3 s</div>
              </div>

              <div className="h3-card" style={{ right: '5%', top: '24%', width: 148, animationDelay: '1.2s' }}>
                <div className="h3-card__label">Rutas activas</div>
                <div className="h3-card__value">12</div>
                <div className="h3-bars">
                  <span style={{ height: '40%' }} />
                  <span style={{ height: '65%' }} />
                  <span style={{ height: '48%' }} />
                  <span style={{ height: '82%' }} />
                  <span style={{ height: '60%' }} />
                  <span style={{ height: '92%' }} />
                  <span style={{ height: '72%' }} />
                </div>
              </div>

              <div className="h3-card" style={{ right: '7%', bottom: '20%', width: 150, animationDelay: '2.1s' }}>
                <div className="h3-card__label">ETA · regresión</div>
                <div className="h3-card__value">54,4 min</div>
                <div className="h3-card__hint">R² 0,959</div>
              </div>

              <div className="cube" aria-hidden="true">
                <div className="cube__face cube__face--front">
                  <span className="cube__seal">TED</span>
                </div>
                <div className="cube__face cube__face--back">
                  <span className="cube__slot" />
                </div>
                <div className="cube__face cube__face--right">
                  <span className="cube__slot" />
                </div>
                <div className="cube__face cube__face--left">
                  <span className="cube__slot" />
                </div>
                <div className="cube__face cube__face--top">
                  <span className="cube__slot" />
                </div>
                <div className="cube__face cube__face--bottom">
                  <span className="cube__slot" />
                </div>
              </div>

              {[
                { l: '18%', t: '32%', d: '8s' },
                { l: '72%', t: '62%', d: '11s' },
                { l: '44%', t: '22%', d: '9s' },
                { l: '58%', t: '78%', d: '12s' },
                { l: '82%', t: '42%', d: '10s' },
                { l: '30%', t: '60%', d: '13s' },
              ].map((p, i) => (
                <span
                  key={i}
                  className="h3-particle"
                  style={{ left: p.l, top: p.t, '--dur': p.d, '--delay': `${i * 0.7}s` } as any}
                />
              ))}
            </div>
          </div>

          <div className="hero3d__caption">
            <span className="hero3d__kicker">Tribunal Electoral Departamental · Cochabamba</span>
            <h2>Monitoreo electoral en tiempo real</h2>
            <p>
              Rutas, vehículos y maletas electorales trazados de extremo a extremo, con
              evidencia firmada y analítica predictiva para la jornada de votación.
            </p>
            <div className="hero3d__stats">
              <div className="hero3d__stat">
                <b>0,3 s</b>
                frecuencia GPS
              </div>
              <div className="hero3d__stat">
                <b>HMAC</b>
                QR verificable
              </div>
              <div className="hero3d__stat">
                <b>24/7</b>
                centro de mando
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="auth__right">
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand__mark" aria-hidden="true" />
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.14em', color: 'var(--gold-600)' }}>
                TED COCHABAMBA
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-2)' }}>
                Sistema de Monitoreo de Rutas Electorales
              </div>
            </div>
          </div>

          <h1 className="auth-title">Acceso institucional</h1>
          <p className="auth-sub">
            Plataforma restringida al personal autorizado del Tribunal Electoral
            Departamental. Autenticación federada con <b>Keycloak</b> (OpenID Connect + PKCE).
          </p>

          {usuario ? (
            <>
              <div className="alert alert-ok" style={{ marginTop: 18 }}>
                <div>
                  Sesión activa como <b>{usuario.preferred_username}</b>
                  {Array.isArray(usuario.realm_access?.roles) && (
                    <div style={{ marginTop: 4, fontSize: 11.5 }}>
                      Roles: {usuario.realm_access.roles.join(', ')}
                    </div>
                  )}
                </div>
              </div>
              <Link href="/" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 14 }}>
                Ir al panel de monitoreo
              </Link>
              <button
                type="button"
                className="btn btn-danger btn-block"
                style={{ marginTop: 8 }}
                onClick={() => cerrarSesionCompleta()}
              >
                Cerrar sesión
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-gold btn-lg btn-block"
                style={{ marginTop: 20 }}
                onClick={() => iniciarLogin()}
              >
                Iniciar sesión con Keycloak
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M5 12h13M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              <div className="auth-divider">Credenciales de demostración</div>

              <div className="stack stack-sm">
                <div className="cred">
                  <div className="cred__row">
                    <b>Monitor</b>
                    <span>solo lectura</span>
                  </div>
                  <div className="cred__row">
                    <code>monitor</code>
                    <code>Monitor2026!</code>
                  </div>
                </div>
                <div className="cred">
                  <div className="cred__row">
                    <b>Administrador</b>
                    <span>control total</span>
                  </div>
                  <div className="cred__row">
                    <code>admin</code>
                    <code>Admin2026!</code>
                  </div>
                </div>
              </div>

              <div className="auth-features">
                <span className="badge badge-blue">GPS 0,3 s</span>
                <span className="badge badge-ok">Trazabilidad QR</span>
                <span className="badge badge-gold">Regresión lineal</span>
                <span className="badge badge-info">Grafana</span>
              </div>

              <p className="auth-note" style={{ marginTop: 18 }}>
                Al ingresar aceptas las políticas de uso y auditoría del sistema. Toda
                acción queda registrada con usuario, fecha y dirección IP.
              </p>
            </>
          )}

          <div className="auth-foot">
            <span>SMRE v1.0 · 2026</span>
            <Link href="/">Volver al inicio</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
