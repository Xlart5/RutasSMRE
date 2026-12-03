import { Module } from '@nestjs/common';
import { RutasModule } from '../rutas/rutas.module';
import { UgleModule } from '../ugle/ugle.module';
import { RuteoController } from './ruteo.controller';
import { RuteoService } from './ruteo.service';

/** UgleModule (y por él NotariosModule) crea antes las tablas que el ruteo referencia. */
@Module({
  imports: [RutasModule, UgleModule],
  controllers: [RuteoController],
  providers: [RuteoService],
})
export class RuteoModule {}
