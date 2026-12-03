import { Controller, Get, Post, Req } from '@nestjs/common';
import { Public } from './public.decorator';
import { Roles } from './roles.decorator';
import { GrafanaTokenService } from './grafana-token.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly grafana: GrafanaTokenService) {}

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

  /** URL que debe usar la app del responsable para GPS y maletas. */
  @Public()
  @Get('movil')
  configMovil() {
    const apiUrl = process.env.MOBILE_API_URL || 'http://localhost:3000';
    const ip = apiUrl.replace(/^[a-z]+:\/\//i, '').split(':')[0];
    const esPrivada =
      /^10\./.test(ip) ||
      /^192\.168\./.test(ip) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
      ip === 'localhost';
    return {
      apiUrl,
      ip,
      puerto: 3000,
      modo: esPrivada ? 'lan' : 'remoto',
      aviso: esPrivada
        ? 'URL de red local: el celular solo conecta mientras está en la misma Wi-Fi. Para otros municipios configure una URL pública (VPN o dominio con HTTPS) en MOBILE_API_URL.'
        : 'URL pública: el celular puede conectar fuera de la red local siempre que tenga internet.',
      actualizadoEn: new Date().toISOString(),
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

  /**
   * Emite la sesión del proxy de Grafana. Solo el panel (admin/monitor) puede
   * pedirla, y el token resultante no sirve para llamar a la API.
   */
  @Roles('admin', 'monitor')
  @Post('grafana-token')
  grafanaToken(@Req() req: any) {
    const claims = req.user ?? {};
    return this.grafana.emitir({
      sub: claims.sub,
      preferred_username:
        claims.preferred_username || claims.email || claims.sub,
      name: claims.name,
      realm_access: { roles: claims.realm_access?.roles ?? [] },
    });
  }
}
