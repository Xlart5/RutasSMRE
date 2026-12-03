import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import AppShell from '../components/AppShell';
import { refrescarToken, token, tokenExpiraPronto } from '../lib/auth';
import { useRequireAuth } from '../lib/useRequireAuth';

const TABLEROS = [
  { id: 'smre-operacion', nombre: 'Operación' },
  { id: 'smre-predictivo', nombre: 'Predictivo' },
];

/**
 * Rangos de tiempo. El modo `kiosk` de Grafana oculta su selector, así que
 * el rango se elige aquí y se pasa a Grafana por URL (`from`/`to`).
 * Por defecto 30 días: el histórico del sistema puede ser anterior a 24 h.
 */
const RANGOS = [
  { id: '24h', nombre: '24 h', from: 'now-24h' },
  { id: '7d', nombre: '7 días', from: 'now-7d' },
  { id: '30d', nombre: '30 días', from: 'now-30d' },
  { id: '90d', nombre: '90 días', from: 'now-90d' },
];

const RANGO_POR_DEFECTO = '30d';

export default function GrafanaPage() {
  const router = useRouter();
  const autorizado = useRequireAuth();
  const [sesionLista, setSesionLista] = useState(false);
  const [errorSesion, setErrorSesion] = useState('');
  const tablero =
    (typeof router.query.d === 'string' && router.query.d) || 'smre-operacion';
  const rangoId =
    (typeof router.query.r === 'string' && router.query.r) ||
    RANGO_POR_DEFECTO;
  const rango = RANGOS.find((x) => x.id === rangoId) || RANGOS[2];

  // Mismo origen: el proxy /grafana-app inyecta la identidad del panel y
  // Grafana no pide un segundo login.
  const src =
    `/grafana-app/d/${encodeURIComponent(tablero)}` +
    `?kiosk&theme=light&refresh=30s&from=${encodeURIComponent(rango.from)}&to=now`;

  useEffect(() => {
    if (!autorizado) return;
    let cancelado = false;

    const asegurarSesion = async () => {
      if (tokenExpiraPronto(120_000)) {
        await refrescarToken();
      }
      const t = token();
      if (!t) return;
      try {
        const r = await fetch('/api/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken: t }),
        });
        if (cancelado) return;
        if (r.ok) {
          setSesionLista(true);
          setErrorSesion('');
        } else {
          setErrorSesion(
            'No se pudo abrir la analítica. Vuelve a iniciar sesión en el panel.',
          );
        }
      } catch {
        if (!cancelado) {
          setErrorSesion('No se pudo abrir la analítica. Revisa la conexión.');
        }
      }
    };

    void asegurarSesion();
    // La sesión del proxy dura 8 h; se renueva mientras el panel siga abierto.
    const id = window.setInterval(
      () => void asegurarSesion(),
      30 * 60 * 1000,
    );
    return () => {
      cancelado = true;
      window.clearInterval(id);
    };
  }, [autorizado]);

  if (!autorizado) return null;

  return (
    <AppShell bleed>
      <Head>
        <title>Analítica · SMRE</title>
      </Head>

      <div className="grafana-embed">
        <div className="grafana-embed__bar">
          <nav className="grafana-embed__tabs" aria-label="Tableros">
            {TABLEROS.map((t) => (
              <Link
                key={t.id}
                href={`/grafana?d=${t.id}&r=${rangoId}`}
                className={`grafana-embed__tab ${t.id === tablero ? 'active' : ''}`}
              >
                {t.nombre}
              </Link>
            ))}
          </nav>

          <div
            className="grafana-embed__rango"
            role="group"
            aria-label="Rango de tiempo"
          >
            {RANGOS.map((r) => (
              <Link
                key={r.id}
                href={`/grafana?d=${tablero}&r=${r.id}`}
                className={`grafana-embed__chip ${r.id === rangoId ? 'active' : ''}`}
              >
                {r.nombre}
              </Link>
            ))}
          </div>

          <Link href="/" className="grafana-embed__volver">
            Volver al panel
          </Link>
        </div>

        <div className="grafana-embed__frame-wrap">
          {errorSesion ? (
            <div className="alert alert-danger" style={{ margin: 16 }}>
              {errorSesion}{' '}
              <Link href="/login" className="btn btn-primary btn-sm">
                Iniciar sesión
              </Link>
            </div>
          ) : sesionLista ? (
            <iframe
              key={src}
              src={src}
              title="Analítica SMRE"
              className="grafana-embed__frame"
              allow="fullscreen"
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            />
          ) : (
            <div style={{ padding: 24 }}>Cargando analítica…</div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
