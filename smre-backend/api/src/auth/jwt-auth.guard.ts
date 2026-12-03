import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { KeycloakTokenService } from './keycloak-token.service';
import { DispositivoTokenService } from './dispositivo-token.service';
import { IS_PUBLIC_KEY } from './public.decorator';

/**
 * Guard global: exige un Bearer token válido en todos los endpoints HTTP,
 * salvo los marcados con @Public().
 *
 * Acepta dos tipos de token:
 *  - Keycloak (panel web y operadores), verificado contra su JWKS.
 *  - Dispositivo (app móvil del chofer), JWT HS256 emitido por la API.
 *
 * Se puede desactivar con AUTH_ENABLED=false (útil en desarrollo).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly keycloak: KeycloakTokenService,
    private readonly dispositivo: DispositivoTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (process.env.AUTH_ENABLED !== 'true') {
      // Desarrollo/pruebas: no se exige token, pero si llega uno de
      // dispositivo válido se usa para identificar al notario (mi-viaje,
      // timeline/mio, verificación). Uno inválido simplemente se ignora.
      if (context.getType() === 'http') {
        const req = context.switchToHttp().getRequest();
        const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
        if (token && this.dispositivo.esTokenDispositivo(token)) {
          req.user = await this.dispositivo.verificar(token).catch(() => undefined);
        }
      }
      return true;
    }

    // Los WebSockets se autentican en GpsGateway.handleConnection
    if (context.getType() !== 'http') return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const header = req.headers?.authorization || '';
    const token = String(header).replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      throw new UnauthorizedException('Token requerido');
    }

    if (this.dispositivo.esTokenDispositivo(token)) {
      req.user = await this.dispositivo.verificar(token);
      return true;
    }

    req.user = await this.keycloak.verificar(token);
    return true;
  }
}
