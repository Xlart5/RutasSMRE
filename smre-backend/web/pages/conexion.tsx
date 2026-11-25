import { useCallback, useEffect, useState } from 'react';
import AppShell from '../components/AppShell';
import { apiFetch } from '../lib/api';
import { useRequireAuth } from '../lib/useRequireAuth';

type ConfigMovil = {
  apiUrl: string;
  ip: string;
  puerto: number;
  modo?: 'lan' | 'remoto';
  aviso?: string;
  actualizadoEn: string;
};

export default function Conexion() {
  const autorizado = useRequireAuth();
  const [config, setConfig] = useState<ConfigMovil | null>(null);
  const [error, setError] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [hostWeb, setHostWeb] = useState('');

  useEffect(() => {
    const h = window.location.hostname;
    if (h && h !== 'localhost' && h !== '127.0.0.1') setHostWeb(h);
  }, []);

  const cargar = useCallback(async () => {
    try {
      const r = await apiFetch('/auth/movil');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setConfig(await r.json());
      setError('');
    } catch (e: any) {
      setError(e?.message || 'No se pudo leer la configuración');
    }
  }, []);

  useEffect(() => {
    if (autorizado) cargar();
  }, [autorizado, cargar]);

  const copiar = async (valor: string) => {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1800);
    } catch {
      setCopiado(false);
    }
  };

  const url = config?.apiUrl || 'http://localhost:3000';
  const ip = config?.ip || url.replace(/^https?:\/\//, '').split(':')[0];

  return (
    <AppShell>
      <div className="page" style={{ maxWidth: 900 }}>
        <div className="eyebrow">Soporte de campo</div>
        <h1 className="page-title">Conexión móvil</h1>
        <p className="page-sub">
          URL que debe configurar la app en <b>Perfil → Servidor del TED</b> para
          GPS, maletas y geocercas.
        </p>

        {config?.aviso && (
          <div className={`alert ${config.modo === 'lan' ? 'alert-info' : 'alert-ok'}`}>
            {config.aviso}
          </div>
        )}
        {error && <div className="alert alert-danger">{error}</div>}

        <div className="card" style={{ padding: 22, marginTop: 18 }}>
          <div className="side-section__title">Servidor para el celular</div>
          <div
            className="code-block"
            style={{
              fontFamily: 'monospace', fontSize: 20, padding: '16px 18px',
              background: 'var(--surface-2, #f1f4f9)', borderRadius: 12,
              margin: '12px 0', wordBreak: 'break-all',
            }}
          >
            {url}
          </div>
          <div className="row row-wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary" onClick={() => copiar(url)}>
              {copiado ? 'Copiado ✓' : 'Copiar URL'}
            </button>
            <button type="button" className="btn btn-outline" onClick={cargar}>
              Actualizar
            </button>
          </div>
          <div className="data-table" style={{ marginTop: 18 }}>
            <table style={{ width: '100%' }}>
              <tbody>
                <tr>
                  <td><b>IP del servidor</b></td>
                  <td className="tabular">{ip}</td>
                </tr>
                <tr>
                  <td><b>Puerto API</b></td>
                  <td className="tabular">{config?.puerto ?? 3000}</td>
                </tr>
                <tr>
                  <td><b>Vista del panel</b></td>
                  <td className="tabular">
                    {hostWeb ? `http://${hostWeb}:3001` : 'http://localhost:3001'}
                  </td>
                </tr>
                <tr>
                  <td><b>Configurado el</b></td>
                  <td>{config ? new Date(config.actualizadoEn).toLocaleString('es-BO') : '—'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {hostWeb && (
          <div className="card" style={{ padding: 22, marginTop: 16 }}>
            <div className="side-section__title">Si entraste por IP (no localhost)</div>
            <p className="page-sub">
              Estás viendo el panel en <code>{hostWeb}</code>. El celular debe usar la
              misma IP pero en el puerto 3000:
            </p>
            <div
              className="code-block"
              style={{ fontFamily: 'monospace', fontSize: 18, padding: 14, background: 'var(--surface-2, #f1f4f9)', borderRadius: 12 }}
            >
              http://{hostWeb}:3000
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ marginTop: 10 }}
              onClick={() => copiar(`http://${hostWeb}:3000`)}
            >
              Copiar
            </button>
          </div>
        )}

        <div className="card" style={{ padding: 22, marginTop: 16 }}>
          <div className="side-section__title">Para trabajar en otro municipio</div>
          <p className="page-sub">
            Una IP <code>192.168.x.x</code> solo existe dentro de la Wi‑Fi del CDL.
            Cuando el responsable sale con el celular, esa dirección deja de responder.
            Para que funcione en campo hay que publicar el servidor de una de estas dos
            formas:
          </p>
          <ol style={{ lineHeight: 1.9, margin: '10px 0 0 18px' }}>
            <li>
              <b>VPN (recomendado para TED):</b> el teléfono se conecta a la VPN
              institucional y mantiene la URL privada del servidor.
            </li>
            <li>
              <b>Dominio/IP pública con HTTPS:</b> publica el puerto 3000 detrás de
              un reverse proxy con certificado y define
              <code>MOBILE_API_URL=https://tu-dominio</code> en <code>.env</code>.
            </li>
          </ol>
          <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
            No basta con abrir el puerto en el router: use HTTPS y restrinja el
            acceso por token, porque la app envía el token JWT del dispositivo.
          </p>
        </div>

        <div className="card" style={{ padding: 22, marginTop: 16 }}>
          <div className="side-section__title">Pasos en la red local (pruebas)</div>
          <ol style={{ lineHeight: 1.9, margin: '10px 0 0 18px' }}>
            <li>Conectar el celular a la <b>misma red Wi-Fi</b> que esta PC.</li>
            <li>Copiar la URL de arriba y pegarla en <b>Perfil → Servidor del TED</b>.</li>
            <li>Iniciar el rastreo; los puntos aparecerán en <b>Rutas por responsable</b>.</li>
          </ol>
        </div>

        <div className="alert alert-info" style={{ marginTop: 16 }}>
          Si cambia la IP Wi‑Fi, ejecuta en la PC:
          <code>powershell -ExecutionPolicy Bypass -File scripts\actualizar-ip.ps1</code>.
          Solo reescribe <code>MOBILE_API_URL</code> en <code>.env</code> (modo LAN).
          Para una URL pública, edita <code>.env</code> a mano y reinicia con
          <code>docker compose up -d --build api web</code>.
        </div>
      </div>
    </AppShell>
  );
}
