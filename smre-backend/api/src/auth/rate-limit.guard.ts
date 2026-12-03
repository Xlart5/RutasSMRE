import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const RATE_LIMIT_KEY = 'smre_rate_limit';

export type RateLimitOptions = {
  limite: number;
  ventanaMs: number;
};

/** Personaliza el límite de una ruta: @RateLimit(120) = 120 req/min. */
export const RateLimit = (limite = 30, ventanaMs = 60_000) =>
  SetMetadata(RATE_LIMIT_KEY, { limite, ventanaMs });

type Registro = { count: number; reset: number };

const LIMITE_DEFECTO = 30;
const VENTANA_DEFECTO = 60_000;

/**
 * Rate limiting en memoria para endpoints sensibles.
 *
 * La clave usa el usuario autenticado cuando existe (los dispositivos comparten
 * IP por NAT) y cae a la IP real de Cloudflare para rutas públicas. No sustituye
 * a un WAF, pero frena fuerza bruta, enumeración y floods de GPS/alertas.
 *
 * Nota: al ser en memoria, cada réplica tiene su propio contador. Si el día de
 * la elección se escala horizontalmente, sustituir por Redis.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private static readonly buckets = new Map<string, Registro>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const opciones =
      this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? { limite: LIMITE_DEFECTO, ventanaMs: VENTANA_DEFECTO };

    const req = context.switchToHttp().getRequest();
    // Cloudflare (túnel) inyecta CF-Connecting-IP con la IP real del cliente.
    // No se confía en X-Forwarded-For: un cliente podría falsificarlo y saltar
    // el límite. Si no hay cabecera de confianza, se usa el socket directo.
    const ip =
      String(req.headers?.['cf-connecting-ip'] || '').trim() ||
      String(req.headers?.['x-real-ip'] || '').trim() ||
      req.socket?.remoteAddress ||
      'desconocido';
    const sujeto = req.user?.sub ? `u:${req.user.sub}` : `ip:${ip}`;
    const ruta = `${req.method} ${req.route?.path || req.originalUrl || req.url}`;
    const clave = `${sujeto}:${ruta}`;
    const ahora = Date.now();

    this.limpiar(ahora);

    const actual = RateLimitGuard.buckets.get(clave);
    if (!actual || actual.reset <= ahora) {
      RateLimitGuard.buckets.set(clave, {
        count: 1,
        reset: ahora + opciones.ventanaMs,
      });
      return true;
    }

    actual.count += 1;
    if (actual.count > opciones.limite) {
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
