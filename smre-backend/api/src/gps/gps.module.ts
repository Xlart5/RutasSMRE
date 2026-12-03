import { Module } from '@nestjs/common';
import { GpsController } from './gps.controller';
import { GpsService } from './gps.service';
import { GpsGateway } from './gps.gateway';
import { AlertasController } from '../alertas/alertas.controller';
import { AlertasService } from '../alertas/alertas.service';

@Module({
  controllers: [GpsController, AlertasController],
  providers: [GpsService, GpsGateway, AlertasService],
  exports: [GpsGateway],
})
export class GpsModule {}
