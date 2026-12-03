import { Module } from '@nestjs/common';
import { NotariosModule } from '../notarios/notarios.module';
import { UgleController } from './ugle.controller';
import { UgleService } from './ugle.service';

/** Importa NotariosModule para que config_logistica exista antes del esquema UGLE. */
@Module({
  imports: [NotariosModule],
  controllers: [UgleController],
  providers: [UgleService],
  exports: [UgleService],
})
export class UgleModule {}
