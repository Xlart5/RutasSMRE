import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { completarLogin } from '../lib/auth';

export default function Callback() {
  const router = useRouter();
  const [mensaje, setMensaje] = useState('Procesando inicio de sesión…');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelado = false;
    completarLogin().then((r) => {
      if (cancelado) return;
      if (r.ok) {
        setMensaje('Sesión iniciada. Redirigiendo al panel…');
        router.replace('/');
      } else {
        setMensaje('No se pudo iniciar sesión');
        setError(r.error || 'Error desconocido');
      }
    });
    return () => {
      cancelado = true;
    };
  }, [router]);

  return (
    <div className="auth auth--simple">
      <div className="auth__right" style={{ width: '100%' }}>
        <div className="auth-card" style={{ textAlign: 'center' }}>
          <span className="brand__mark" aria-hidden="true" style={{ margin: '0 auto 16px' }} />
          <h1 className="auth-title" style={{ fontSize: 22 }}>
            {error ? 'Acceso no completado' : 'Verificando credenciales'}
          </h1>
          <p className="auth-sub" style={{ marginBottom: 18 }}>
            {mensaje}
          </p>

          {!error && <span className="spinner spinner--dark" style={{ margin: '0 auto 16px', width: 24, height: 24 }} />}

          {error && (
            <>
              <div className="alert alert-danger" style={{ textAlign: 'left', marginBottom: 14 }}>
                {error}
              </div>
              <Link href="/login" className="btn btn-primary btn-block">
                Volver al inicio de sesión
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
