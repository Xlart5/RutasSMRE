import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AppShell from '../components/AppShell';
import { useRequireAuth } from '../lib/useRequireAuth';

const GRAFANA_URL =
  process.env.NEXT_PUBLIC_GRAFANA_URL || 'http://localhost:3002';

const TABLEROS = [
  { id: 'smre-operacion', nombre: 'Operación' },
  { id: 'smre-predictivo', nombre: 'Predictivo' },
];

export default function GrafanaPage() {
  const router = useRouter();
  const autorizado = useRequireAuth();
  const tablero = (typeof router.query.d === 'string' && router.query.d) || 'smre-operacion';
  const src = `${GRAFANA_URL}/d/${encodeURIComponent(tablero)}?kiosk&theme=light&refresh=30s`;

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
                href={`/grafana?d=${t.id}`}
                className={`grafana-embed__tab ${t.id === tablero ? 'active' : ''}`}
              >
                {t.nombre}
              </Link>
            ))}
          </nav>
          <Link href="/" className="grafana-embed__volver">
            Volver al panel
          </Link>
        </div>

        <div className="grafana-embed__frame-wrap">
          <iframe
            key={src}
            src={src}
            title="Analítica SMRE"
            className="grafana-embed__frame"
            allow="fullscreen"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
          />
        </div>
      </div>
    </AppShell>
  );
}
