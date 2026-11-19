import { Controller, Get, Req } from '@nestjs/common';
import { Public } from './public.decorator';

@Controller('auth')
export class AuthController {
  /** Configuración pública del cliente OIDC para el panel web. */
  @Public()
  @Get('config')
  config() {
    return {
      enabled: process.env.AUTH_ENABLED === 'true',
      url: process.env.PUBLIC_KEYCLOAK_URL || 'http://localhost:8080',
      realm: process.env.KEYCLOAK_REALM || 'smre',
      clientId: process.env.AUTH_CLIENT_ID || 'smre-web',
    };
  }

  /** Devuelve el perfil del token ya validado por JwtAuthGuard. */
  @Get('perfil')
  perfil(@Req() req: any) {
    const claims = req.user ?? {};
    return {
      usuario: claims.preferred_username,
      nombre: claims.name,
      email: claims.email,
      roles: claims.realm_access?.roles ?? [],
      expira: claims.exp,
    };
  }
}
