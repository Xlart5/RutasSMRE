import { Module } from '@nestjs/common';
import { GpsModule } from '../gps/gps.module';
import { MaletasController } from './maletas.controller';
import { MaletasService } from './maletas.service';

@Module({
  imports: [GpsModule],
  controllers: [MaletasController],
  providers: [MaletasService],
  exports: [MaletasService],
})
export class MaletasModule {}
