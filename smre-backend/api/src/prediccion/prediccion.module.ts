import { Module } from '@nestjs/common';
import { PrediccionController } from './prediccion.controller';
import { PrediccionService } from './prediccion.service';

@Module({
  controllers: [PrediccionController],
  providers: [PrediccionService],
  exports: [PrediccionService],
})
export class PrediccionModule {}
