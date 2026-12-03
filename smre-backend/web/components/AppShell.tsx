import Link from 'next/link';
import { useRouter } from 'next/router';
import { ReactNode, useEffect, useState } from 'react';
import UserMenu from './UserMenu';

type NavItem = { href: string; label: string; icon: ReactNode };

function IconLive() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="3" fill="currentColor" />
      <path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M8.6 8.6a4.8 4.8 0 0 0 0 6.8M15.4 8.6a4.8 4.8 0 0 1 0 6.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity=".65" />
    </svg>
  );
}
function IconPeople() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.7.6 2.7 2.2 3 4.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" opacity=".7" />
    </svg>
  );
}

function IconBuilding() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 20V9l8-5 8 5v11" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M9 20v-5h6v5M3 20h18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="m9.5 10.5 1.8 1.8 3.4-3.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconBus() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="16" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="M4 11h16M8 17v2.5M16 17v2.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="8" cy="14" r="1" fill="currentColor" />
      <circle cx="16" cy="14" r="1" fill="currentColor" />
    </svg>
  );
}

function IconHistory() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M3 4.5V9h4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 7.5V12l3 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function IconBox() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3 4 7.2v9.6L12 21l8-4.2V7.2L12 3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M4.3 7.3 12 11.5l7.7-4.2M12 11.5V21" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="m8 5.2 8 4.3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
function IconChart() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 19.5h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="5.5" y="11" width="3.4" height="6" rx="1" fill="currentColor" opacity=".85" />
      <rect x="10.6" y="7" width="3.4" height="10" rx="1" fill="currentColor" />
      <rect x="15.7" y="9.5" width="3.4" height="7.5" rx="1" fill="currentColor" opacity=".65" />
      <path d="m5 7.5 4.2-2.6 3.5 2 5.3-3.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity=".8" />
    </svg>
  );
}
function IconTrend() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3.5 17.5 9 11.8l3.4 3.1 7.6-8.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15.5 6.5H20v4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3.5 20.5h17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".55" />
    </svg>
  );
}
function IconRoute() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="5.5" cy="18.5" r="2.2" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="18.5" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M7.7 18.5h5.1a3 3 0 0 0 0-6h-1.6a3 3 0 0 1 0-6h5.1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
function IconWifi() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2.5 8.5a14 14 0 0 1 19 0M5.5 12a9.5 9.5 0 0 1 13 0M8.5 15.5a5 5 0 0 1 7 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="12" cy="19" r="1.4" fill="currentColor" />
    </svg>
  );
}
function IconSun() {  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
function IconMoon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.4 8.4 0 1 0 10.2 10.2Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}
function IconMenu() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}
function IconClose() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

function Clock() {
  const [hora, setHora] = useState('--:--:--');
  useEffect(() => {
    const tick = () =>
      setHora(
        new Date().toLocaleTimeString('es-BO', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }),
      );
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <span className="header-clock" title="Hora local del centro de mando">
      <span className="header-clock__dot" />
      <span className="tabular">{hora}</span>
    </span>
  );
}

const NAV: NavItem[] = [
  { href: '/', label: 'En vivo', icon: <IconLive /> },
  { href: '/notarios', label: 'Notarios', icon: <IconPeople /> },
  { href: '/recintos', label: 'Recintos', icon: <IconBuilding /> },
  { href: '/asignacion', label: 'Asignación', icon: <IconBox /> },
  { href: '/ugle', label: 'UGLE', icon: <IconBus /> },
  { href: '/ruteo', label: 'Generar rutas', icon: <IconRoute /> },
  { href: '/despliegue', label: 'Despliegue', icon: <IconLive /> },
  { href: '/cronologia', label: 'Cronología', icon: <IconHistory /> },
  { href: '/historial', label: 'Historial', icon: <IconHistory /> },
  { href: '/rutas', label: 'Rutas por responsable', icon: <IconRoute /> },
  { href: '/maletas', label: 'Maletas', icon: <IconBox /> },
  { href: '/cdl', label: 'CDL · Despacho', icon: <IconBox /> },
  { href: '/prediccion', label: 'Predicción', icon: <IconTrend /> },
  { href: '/conexion', label: 'Conexión móvil', icon: <IconWifi /> },
];

export function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const actual = document.documentElement.getAttribute('data-theme');
    setTheme(actual === 'dark' ? 'dark' : 'light');
  }, []);

  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('smre_theme', next);
    } catch {
      /* almacenamiento no disponible */
    }
  };

  return { theme, toggle };
}

export function ThemeButton({ className = '' }: { className?: string }) {
  const { theme, toggle } = useTheme();
  return (
    <button
      type="button"
      className={`header-btn ${className}`}
      onClick={toggle}
      title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
    >
      {theme === 'dark' ? <IconSun /> : <IconMoon />}
    </button>
  );
}

type Props = {
  children: ReactNode;
  /** Permite scroll vertical del contenido (por defecto sí). */
  scroll?: boolean;
  /** Pantalla a pantalla completa sin padding (mapas). */
  bleed?: boolean;
};

export default function AppShell({ children, scroll = true, bleed = false }: Props) {
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    setDrawer(false);
  }, [router.pathname]);

  useEffect(() => {
    document.body.style.overflow = drawer ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [drawer]);

  const activo = (href: string) =>
    href === '/' ? router.pathname === '/' : router.pathname.startsWith(href);

  return (
    <div className="app-shell">
      <header className="app-header">
        <Link href="/" className="brand" aria-label="SMRE">
          <span className="brand__mark" aria-hidden="true" />
          <span className="brand__text">
            <span className="brand__title">SMRE</span>
          </span>
        </Link>

        <nav className="nav" aria-label="Navegación principal">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`nav-link ${activo(item.href) ? 'active' : ''}`}
              aria-current={activo(item.href) ? 'page' : undefined}
            >
              {item.icon}
              {item.label}
            </Link>
          ))}
          <Link className="nav-link" href="/grafana" aria-current={activo('/grafana') ? 'page' : undefined}>
            <IconChart />
            Analítica
          </Link>
        </nav>

        <div className="header-actions">
          <Clock />
          <ThemeButton />
          <UserMenu />
          <button
            type="button"
            className="header-btn hamburger"
            onClick={() => setDrawer(true)}
            aria-label="Abrir menú"
            aria-expanded={drawer}
          >
            <IconMenu />
          </button>
        </div>
      </header>

      <main className={`app-main ${scroll ? 'app-main--scroll' : ''}`}>
        <div className={bleed ? 'bleed' : scroll ? 'page' : 'page page--flush'}>
          {children}
        </div>
      </main>

      <div
        className={`drawer-backdrop ${drawer ? 'open' : ''}`}
        onClick={() => setDrawer(false)}
        aria-hidden="true"
      />
      <aside className={`drawer ${drawer ? 'open' : ''}`} aria-label="Menú" aria-hidden={!drawer}>
        <div className="drawer__head">
          <span className="brand" style={{ color: 'var(--text)' }}>
            <span className="brand__mark" aria-hidden="true" />
            <span className="brand__text">
              <span className="brand__title" style={{ color: 'var(--text)' }}>SMRE</span>
            </span>
          </span>
          <button type="button" className="header-btn" style={{ color: 'var(--text)', borderColor: 'var(--border)', background: 'var(--surface-2)' }} onClick={() => setDrawer(false)} aria-label="Cerrar menú">
            <IconClose />
          </button>
        </div>
        <div className="drawer__nav">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`drawer__link ${activo(item.href) ? 'active' : ''}`}
            >
              {item.icon}
              {item.label}
            </Link>
          ))}
          <Link className="drawer__link" href="/grafana">
            <IconChart />
            Analítica
          </Link>
        </div>
        <div className="divider" />
        <UserMenu variant="drawer" />
        <div className="drawer__foot">
          <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
            SMRE
          </div>
        </div>
      </aside>
    </div>
  );
}
