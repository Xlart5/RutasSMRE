import { Module } from '@nestjs/common';
import { GpsModule } from '../gps/gps.module';
import { RuteoModule } from '../ruteo/ruteo.module';
import { DespliegueController } from './despliegue.controller';
import { DespliegueService } from './despliegue.service';

/** RuteoModule crea antes las columnas de rutas que este módulo usa. */
@Module({
  imports: [GpsModule, RuteoModule],
  controllers: [DespliegueController],
  providers: [DespliegueService],
})
export class DespliegueModule {}
