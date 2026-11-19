import { Module } from '@nestjs/common';
import { MaletasController } from './maletas.controller';
import { MaletasService } from './maletas.service';

@Module({
  controllers: [MaletasController],
  providers: [MaletasService],
  exports: [MaletasService],
})
export class MaletasModule {}
