import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller';
import { KeycloakTokenService } from './keycloak-token.service';
import { DispositivoTokenService } from './dispositivo-token.service';
import { GrafanaTokenService } from './grafana-token.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    KeycloakTokenService,
    DispositivoTokenService,
    GrafanaTokenService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [KeycloakTokenService, DispositivoTokenService, GrafanaTokenService],
})
export class AuthModule {}
