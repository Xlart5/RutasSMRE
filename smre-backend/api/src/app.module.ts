import { Module } from '@nestjs/common';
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
import { HealthController } from './health.controller';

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
  ],
  controllers: [HealthController],
  providers: [],
})
export class AppModule {}
