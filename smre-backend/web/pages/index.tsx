import dynamic from 'next/dynamic';
import AppShell from '../components/AppShell';
import { useRequireAuth } from '../lib/useRequireAuth';

const MapView = dynamic(() => import('../components/MapView'), { ssr: false });

export default function Home() {
  const autorizado = useRequireAuth();

  if (!autorizado) {
    return (
      <div className="boot">
        <div className="boot__card">
          <span className="spinner spinner--dark" />
          <div>
            <div className="boot__title">Verificando sesión…</div>
            <div className="boot__sub">Conectando con el servidor de monitoreo</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell scroll={false} bleed>
      <MapView />
    </AppShell>
  );
}
