import { Module } from '@nestjs/common';
import { RecintosModule } from '../recintos/recintos.module';
import { AsignacionController } from './asignacion.controller';
import { AsignacionService } from './asignacion.service';

/** Importa RecintosModule (y por él NotariosModule) para crear su esquema después. */
@Module({
  imports: [RecintosModule],
  controllers: [AsignacionController],
  providers: [AsignacionService],
})
export class AsignacionModule {}
