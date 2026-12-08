import Link from 'next/link';
import { useRouter } from 'next/router';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NAVEGACION, buscarModulos, moduloActivo, type GrupoNav } from '../lib/navegacion';
import {
  IconBuscar,
  IconCerrar,
  IconEnter,
  IconLuna,
  IconMenu,
  IconPanel,
  IconSol,
  IconoModulo,
} from './Iconos';
import UserMenu from './UserMenu';
import { cambiarDemo, demoActivo, reiniciarDemo } from '../lib/demo';

// ------------------------------------------------------------------ tema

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
  const texto = theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  return (
    <button type="button" className={`tb-btn ${className}`} onClick={toggle} title={texto} aria-label={texto}>
      {theme === 'dark' ? <IconSol /> : <IconLuna />}
    </button>
  );
}

// ----------------------------------------------------------------- reloj

function Reloj() {
  const [hora, setHora] = useState('--:--');
  useEffect(() => {
    const tick = () =>
      setHora(new Date().toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false }));
    tick();
    const t = window.setInterval(tick, 15_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <span className="tb-reloj" title="Hora del centro de monitoreo (Bolivia)">
      <time className="tabular">{hora}</time>
    </span>
  );
}

// ----------------------------------------------------------------- demo

/** «Probar demo»: todo el panel pasa a datos de prueba; nada se guarda. */
function BotonDemo() {
  const [activo, setActivo] = useState(false);
  useEffect(() => setActivo(demoActivo()), []);
  if (activo) {
    return (
      <span className="tb-demo" role="status">
        <span className="badge badge-warn">Modo demo · datos de prueba</span>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => {
            if (window.confirm('¿Reiniciar la demo? Vuelve al inicio de la jornada: todos en el CDL y las alertas cerradas se vuelven a abrir.')) reiniciarDemo();
          }}
          title="Volver al inicio de la jornada de prueba"
        >
          Reiniciar demo
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => cambiarDemo(false)}>
          Salir de la demo
        </button>
      </span>
    );
  }
  return (
    <button type="button" className="btn btn-outline btn-sm" onClick={() => cambiarDemo(true)} title="Ver el panel con datos de prueba, sin tocar los datos reales">
      Probar demo
    </button>
  );
}

// -------------------------------------------------------- barra lateral

const esActivo = (pathname: string, href: string) =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

function Grupo({ grupo, pathname, rail }: { grupo: GrupoNav; pathname: string; rail: boolean }) {
  const idTitulo = `nav-${grupo.id}`;
  const lista = (
    <ul className={`sb-lista ${grupo.secuencia ? 'sb-lista--pasos' : ''}`} aria-labelledby={idTitulo}>
      {grupo.items.map((item, i) => {
        const activo = esActivo(pathname, item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              className={`sb-link ${activo ? 'is-activo' : ''}`}
              aria-current={activo ? 'page' : undefined}
              data-tip={rail ? item.titulo : undefined}
            >
              {grupo.secuencia ? (
                <span className="sb-paso" aria-hidden="true">
                  {i + 1}
                </span>
              ) : (
                <span className="sb-icono">
                  <IconoModulo nombre={item.icono} />
                </span>
              )}
              <span className="sb-texto">
                {grupo.secuencia && <span className="sr-only">Paso {i + 1}: </span>}
                {item.titulo}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <section className="sb-grupo">
      <h2 id={idTitulo} className="sb-grupo__titulo">
        {grupo.titulo}
      </h2>
      {lista}
    </section>
  );
}

function BarraLateral({
  pathname,
  rail,
  cajon,
  onAlternarRail,
  onCerrar,
  botonCerrarRef,
}: {
  pathname: string;
  rail: boolean;
  cajon?: boolean;
  onAlternarRail?: () => void;
  onCerrar?: () => void;
  botonCerrarRef?: React.RefObject<HTMLButtonElement>;
}) {
  return (
    <div className={`sidebar ${rail ? 'is-rail' : ''} ${cajon ? 'is-cajon' : ''}`}>
      <div className="sb-cabeza">
        <Link href="/" className="sb-marca" aria-label="SMRE · ir al mapa en vivo">
          <span className="brand__mark" aria-hidden="true" />
          <span className="sb-marca__texto">
            <span className="sb-marca__nombre">SMRE</span>
            <span className="sb-marca__sub">TED Cochabamba</span>
          </span>
        </Link>
        {cajon && (
          <button ref={botonCerrarRef} type="button" className="sb-boton" onClick={onCerrar} aria-label="Cerrar menú">
            <IconCerrar />
          </button>
        )}
      </div>

      <nav className="sb-nav" aria-label="Módulos del sistema">
        {NAVEGACION.map((g) => (
          <Grupo key={g.id} grupo={g} pathname={pathname} rail={rail} />
        ))}
      </nav>

      <div className="sb-pie">
        <UserMenu />
        {!cajon && (
          <button
            type="button"
            className="sb-boton sb-boton--rail"
            onClick={onAlternarRail}
            aria-pressed={rail}
            aria-label={rail ? 'Expandir el menú lateral' : 'Contraer el menú lateral'}
            title={rail ? 'Expandir menú' : 'Contraer menú'}
          >
            <IconPanel />
            <span className="sb-texto">Contraer menú</span>
          </button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------ buscador rápido

function Buscador({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const router = useRouter();
  const [texto, setTexto] = useState('');
  const [indice, setIndice] = useState(0);
  const campo = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const resultados = useMemo(() => buscarModulos(texto), [texto]);

  useEffect(() => {
    if (!abierto) return;
    setTexto('');
    setIndice(0);
    const previo = document.activeElement as HTMLElement | null;
    window.setTimeout(() => campo.current?.focus(), 0);
    return () => previo?.focus?.();
  }, [abierto]);

  useEffect(() => setIndice(0), [texto]);

  useEffect(() => {
    lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [indice]);

  if (!abierto) return null;

  const ir = (href: string) => {
    onCerrar();
    if (href !== router.pathname) router.push(href);
  };

  const teclas = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndice((i) => Math.min(resultados.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndice((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && resultados[indice]) {
      e.preventDefault();
      ir(resultados[indice].href);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCerrar();
    } else if (e.key === 'Tab') {
      // El foco se queda en el campo: la lista se recorre con las flechas.
      e.preventDefault();
    }
  };

  let grupoPrevio = '';
  return (
    <div className="cmdk-fondo" onMouseDown={onCerrar}>
      <div
        className="cmdk"
        role="dialog"
        aria-modal="true"
        aria-label="Ir a un módulo"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={teclas}
      >
        <div className="cmdk__campo">
          <IconBuscar />
          <input
            ref={campo}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ir a… (notarios, rutas, maletas)"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-lista"
            aria-autocomplete="list"
            aria-activedescendant={resultados[indice] ? `cmdk-${indice}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="cmdk-lista" ref={lista} className="cmdk__lista" role="listbox" aria-label="Módulos">
          {resultados.map((m, i) => {
            const encabezado = !texto && m.grupo.id !== grupoPrevio ? m.grupo.titulo : null;
            grupoPrevio = m.grupo.id;
            const paso = m.grupo.secuencia ? m.grupo.items.findIndex((x) => x.href === m.href) + 1 : null;
            return [
              encabezado && (
                <li key={`g-${m.grupo.id}`} role="presentation" className="cmdk__grupo">
                  {encabezado}
                </li>
              ),
              <li
                key={m.href}
                id={`cmdk-${i}`}
                role="option"
                aria-selected={i === indice}
                className={`cmdk__item ${i === indice ? 'is-sel' : ''}`}
                onMouseMove={() => setIndice(i)}
                onClick={() => ir(m.href)}
              >
                <span className="cmdk__icono">{paso ? <span className="sb-paso">{paso}</span> : <IconoModulo nombre={m.icono} />}</span>
                <span className="cmdk__texto">
                  <span className="cmdk__titulo">{m.titulo}</span>
                  <span className="cmdk__desc">{m.descripcion}</span>
                </span>
                {texto && <span className="cmdk__grupo-tag">{m.grupo.titulo}</span>}
                {i === indice && (
                  <span className="cmdk__enter" aria-hidden="true">
                    <IconEnter />
                  </span>
                )}
              </li>,
            ];
          })}
          {!resultados.length && (
            <li className="cmdk__vacio" role="presentation">
              Ningún módulo coincide con “{texto}”. Pruebe con otra palabra, por ejemplo “rutas”.
            </li>
          )}
        </ul>
        <div className="cmdk__pie" aria-hidden="true">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> moverse
          </span>
          <span>
            <kbd>Enter</kbd> abrir
          </span>
        </div>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- shell

type Props = {
  children: ReactNode;
  /** Permite scroll vertical del contenido (por defecto sí). */
  scroll?: boolean;
  /** Pantalla a pantalla completa sin padding (mapas). */
  bleed?: boolean;
};

const CLAVE_RAIL = 'smre_menu_contraido';

export default function AppShell({ children, scroll = true, bleed = false }: Props) {
  const router = useRouter();
  const [cajon, setCajon] = useState(false);
  const [rail, setRail] = useState(false);
  const [buscador, setBuscador] = useState(false);
  const [atajo, setAtajo] = useState('Ctrl K');
  const cajonRef = useRef<HTMLElement>(null);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const hamburguesaRef = useRef<HTMLButtonElement>(null);
  const actual = moduloActivo(router.pathname);

  // Preferencia del menú contraído; por defecto contraído en pantallas medianas.
  useEffect(() => {
    try {
      const guardado = localStorage.getItem(CLAVE_RAIL);
      setRail(guardado ? guardado === '1' : window.innerWidth < 1280);
    } catch {
      setRail(window.innerWidth < 1280);
    }
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setAtajo('⌘ K');
  }, []);

  const alternarRail = () =>
    setRail((r) => {
      try {
        localStorage.setItem(CLAVE_RAIL, r ? '0' : '1');
      } catch {
        /* sin almacenamiento */
      }
      return !r;
    });

  useEffect(() => {
    setCajon(false);
    setBuscador(false);
  }, [router.pathname]);

  const cerrarCajon = useCallback(() => {
    setCajon(false);
    hamburguesaRef.current?.focus();
  }, []);

  // Cajón móvil: bloquea el fondo, enfoca "Cerrar" y responde a Escape.
  useEffect(() => {
    const el = cajonRef.current;
    if (el) {
      if (cajon) el.removeAttribute('inert');
      else el.setAttribute('inert', '');
    }
    if (!cajon) return;
    document.body.style.overflow = 'hidden';
    cerrarRef.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && cerrarCajon();
    window.addEventListener('keydown', esc);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', esc);
    };
  }, [cajon, cerrarCajon]);

  // Atajos: Ctrl/⌘+K abre el buscador; "/" también, si no se está escribiendo.
  useEffect(() => {
    const teclas = (e: KeyboardEvent) => {
      const escribiendo = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable="true"]');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setBuscador((b) => !b);
      } else if (e.key === '/' && !escribiendo && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setBuscador(true);
      }
    };
    window.addEventListener('keydown', teclas);
    return () => window.removeEventListener('keydown', teclas);
  }, []);

  return (
    <div className={`app-shell ${rail ? 'is-rail' : ''}`}>
      <a href="#contenido" className="saltar">
        Saltar al contenido
      </a>

      <aside className="app-sidebar" aria-label="Menú principal">
        <BarraLateral pathname={router.pathname} rail={rail} onAlternarRail={alternarRail} />
      </aside>

      <div className="app-columna">
        <header className="topbar">
          <button
            ref={hamburguesaRef}
            type="button"
            className="tb-btn tb-hamburguesa"
            onClick={() => setCajon(true)}
            aria-label="Abrir menú"
            aria-expanded={cajon}
            aria-controls="menu-movil"
          >
            <IconMenu />
          </button>

          <nav className="migas" aria-label="Ubicación">
            {actual ? (
              <ol>
                <li className="migas__grupo">{actual.grupo.titulo}</li>
                <li aria-current="page">{actual.titulo}</li>
              </ol>
            ) : (
              <ol>
                <li aria-current="page">SMRE</li>
              </ol>
            )}
          </nav>

          <div className="tb-acciones">
            <button type="button" className="tb-buscar" onClick={() => setBuscador(true)} aria-keyshortcuts="Control+K">
              <IconBuscar />
              <span className="tb-buscar__texto">Ir a un módulo</span>
              <kbd>{atajo}</kbd>
            </button>
            <BotonDemo />
            <Reloj />
            <ThemeButton />
          </div>
        </header>

        <main id="contenido" tabIndex={-1} className={`app-main ${scroll ? 'app-main--scroll' : ''}`}>
          <div className={bleed ? 'bleed' : scroll ? 'page' : 'page page--flush'}>{children}</div>
        </main>
      </div>

      <div className={`drawer-backdrop ${cajon ? 'open' : ''}`} onClick={cerrarCajon} aria-hidden="true" />
      <aside
        id="menu-movil"
        ref={cajonRef}
        className={`cajon ${cajon ? 'open' : ''}`}
        aria-label="Menú"
        aria-hidden={!cajon}
        role="dialog"
        aria-modal={cajon || undefined}
      >
        <BarraLateral pathname={router.pathname} rail={false} cajon onCerrar={cerrarCajon} botonCerrarRef={cerrarRef} />
      </aside>

      <Buscador abierto={buscador} onCerrar={() => setBuscador(false)} />
    </div>
  );
}
