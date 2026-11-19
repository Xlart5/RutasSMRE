import type { AppProps } from 'next/app';
import { useEffect } from 'react';
import '../styles/globals.css';

export default function App({ Component, pageProps }: AppProps) {
  useEffect(() => {
    // Refuerza el tema resuelto en _document (por si cambió en otra pestaña).
    try {
      const guardado = localStorage.getItem('smre_theme');
      if (guardado === 'dark' || guardado === 'light') {
        document.documentElement.setAttribute('data-theme', guardado);
      }
    } catch {
      /* almacenamiento no disponible */
    }

    const sync = (e: StorageEvent) => {
      if (e.key === 'smre_theme' && (e.newValue === 'dark' || e.newValue === 'light')) {
        document.documentElement.setAttribute('data-theme', e.newValue);
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  return <Component {...pageProps} />;
}
