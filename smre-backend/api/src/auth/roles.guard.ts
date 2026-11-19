import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';

/**
 * Guard global de roles. Se ejecuta después de JwtAuthGuard, por lo que
 * `req.user` ya contiene las claims verificadas del token de Keycloak.
 * Si el handler no declara @Roles(), la petición continúa.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (process.env.AUTH_ENABLED !== 'true') return true;
    if (context.getType() !== 'http') return true;

    const requeridos = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requeridos || requeridos.length === 0) return true;

    const req = context.switchToHttp().getRequest();
    const roles: string[] = req.user?.realm_access?.roles ?? [];

    if (!requeridos.some((rol) => roles.includes(rol))) {
      throw new ForbiddenException(
        `Rol insuficiente. Requiere: ${requeridos.join(' o ')}`,
      );
    }
    return true;
  }
}
