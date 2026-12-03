import { Module } from '@nestjs/common';
import { NotariosModule } from '../notarios/notarios.module';
import { RecintosController } from './recintos.controller';
import { RecintosService } from './recintos.service';

/** Importa NotariosModule para que su esquema se cree antes que el de recintos. */
@Module({
  imports: [NotariosModule],
  controllers: [RecintosController],
  providers: [RecintosService],
})
export class RecintosModule {}
