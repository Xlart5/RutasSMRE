import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { token } from './auth';

/**
 * Exige sesión activa. Devuelve false mientras verifica (para no renderizar
 * datos sin autenticar) y redirige a /login si no hay token.
 */
export function useRequireAuth(): boolean {
  const router = useRouter();
  const [autorizado, setAutorizado] = useState(false);

  useEffect(() => {
    if (token()) {
      setAutorizado(true);
    } else {
      router.replace('/login');
    }
  }, [router]);

  return autorizado;
}
