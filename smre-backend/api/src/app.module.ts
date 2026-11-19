import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database/database.module';
import { GpsModule } from './gps/gps.module';
import { AuthModule } from './auth/auth.module';
import { AnaliticaModule } from './analitica/analitica.module';
import { MaletasModule } from './maletas/maletas.module';
import { StorageModule } from './storage/storage.module';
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
  ],
  controllers: [HealthController],
  providers: [],
})
export class AppModule {}
