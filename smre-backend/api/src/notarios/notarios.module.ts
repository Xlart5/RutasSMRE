import { Module } from '@nestjs/common';
import { NotariosController } from './notarios.controller';
import { NotariosService } from './notarios.service';

@Module({
  controllers: [NotariosController],
  providers: [NotariosService],
  exports: [NotariosService],
})
export class NotariosModule {}
