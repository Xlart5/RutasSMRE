import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';

/** Límite por IP + ruta para endpoints públicos sensibles (login/registro). */
const LIMITE = 30;
const VENTANA_MS = 60_000;

type Registro = { count: number; reset: number };

/**
 * Rate limiting en memoria para endpoints públicos de autenticación y alta de
 * dispositivos. No sustituye a un WAF, pero frena fuerza bruta y enumeración
 * básica sin añadir dependencias.
 *
 * Nota: al ser en memoria, cada réplica tiene su propio contador. Si el día de
 * la elección se escala horizontalmente, sustituir por Redis.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private static readonly buckets = new Map<string, Registro>();

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    // Cloudflare (túnel) inyecta CF-Connecting-IP con la IP real del cliente.
    // No se confía en X-Forwarded-For: un cliente podría falsificarlo y saltar
    // el límite. Si no hay cabecera de confianza, se usa el socket directo.
    const ip =
      String(req.headers?.['cf-connecting-ip'] || '').trim() ||
      String(req.headers?.['x-real-ip'] || '').trim() ||
      req.socket?.remoteAddress ||
      'desconocido';
    const ruta = `${req.method} ${req.route?.path || req.originalUrl || req.url}`;
    const clave = `${ip}:${ruta}`;
    const ahora = Date.now();

    this.limpiar(ahora);

    const actual = RateLimitGuard.buckets.get(clave);
    if (!actual || actual.reset <= ahora) {
      RateLimitGuard.buckets.set(clave, {
        count: 1,
        reset: ahora + VENTANA_MS,
      });
      return true;
    }

    actual.count += 1;
    if (actual.count > LIMITE) {
      const segundos = Math.max(1, Math.ceil((actual.reset - ahora) / 1000));
      throw new HttpException(
        `Demasiadas solicitudes. Reintente en ${segundos} s.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  /** Evita que el mapa crezca sin límite en procesos de larga duración. */
  private limpiar(ahora: number): void {
    if (RateLimitGuard.buckets.size < 10_000) return;
    for (const [clave, registro] of RateLimitGuard.buckets) {
      if (registro.reset <= ahora) RateLimitGuard.buckets.delete(clave);
    }
  }
}
