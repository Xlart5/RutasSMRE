import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { GpsModule } from './gps/gps.module';
import { AuthModule } from './auth/auth.module';
import { AnaliticaModule } from './analitica/analitica.module';
import { MaletasModule } from './maletas/maletas.module';
import { StorageModule } from './storage/storage.module';
import { RutasModule } from './rutas/rutas.module';
import { PrediccionModule } from './prediccion/prediccion.module';
import { DispositivosModule } from './dispositivos/dispositivos.module';
import { CdlModule } from './cdl/cdl.module';
import { NotariosModule } from './notarios/notarios.module';
import { RecintosModule } from './recintos/recintos.module';
import { AsignacionModule } from './asignacion/asignacion.module';
import { UgleModule } from './ugle/ugle.module';
import { RuteoModule } from './ruteo/ruteo.module';
import { DespliegueModule } from './despliegue/despliegue.module';
import { TimelineModule } from './timeline/timeline.module';
import { HealthController } from './health.controller';
import { SecurityLogFilter } from './common/security-log.filter';

@Module({
  imports: [
    ConfigModule.forRoot(),
    DatabaseModule,
    StorageModule,
    GpsModule,
    AuthModule,
    AnaliticaModule,
    MaletasModule,
    RutasModule,
    PrediccionModule,
    DispositivosModule,
    CdlModule,
    NotariosModule,
    RecintosModule,
    AsignacionModule,
    UgleModule,
    RuteoModule,
    DespliegueModule,
    TimelineModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: SecurityLogFilter }],
})
export class AppModule {}
