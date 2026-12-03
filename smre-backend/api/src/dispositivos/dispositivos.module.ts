import { Module } from '@nestjs/common';
import { DispositivosController } from './dispositivos.controller';
import { NotariosModule } from '../notarios/notarios.module';
import { DispositivosService } from './dispositivos.service';

@Module({
  imports: [NotariosModule],
  controllers: [DispositivosController],
  providers: [DispositivosService],
  exports: [DispositivosService],
})
export class DispositivosModule {}
