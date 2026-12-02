import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { PlanificarRutaDto } from './dto/planificar-ruta.dto';
import { RutasService } from './rutas.service';

@Controller('rutas')
export class RutasController {
  constructor(private readonly rutas: RutasService) {}

  /** Catálogo de recintos con coordenadas. */
  @Roles('admin', 'monitor')
  @Get('recintos')
  recintos() {
    return this.rutas.listarRecintos();
  }

  /** Rutas planificadas o en curso. */
  @Roles('admin', 'monitor')
  @Get('activas')
  activas() {
    return this.rutas.listarActivas();
  }

  /** Proyección a corto plazo sobre la ruta planificada. */
  @Roles('admin', 'monitor')
  @Get(':id/prediccion')
  prediccion(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('horizonte') horizonte?: string,
    @Query('regresion') regresion?: string,
  ) {
    return this.rutas.prediccion(
      id,
      Number(horizonte) || 90,
      Number(regresion) || 300,
    );
  }

  /** Detalle de la ruta con paradas ordenadas y geometría. */
  @Roles('admin', 'monitor')
  @Get(':id')
  async ruta(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    const ruta = await this.rutas.obtenerRuta(id);
    if (!ruta) throw new NotFoundException('Ruta no encontrada');
    return ruta;
  }

  /** Planifica una ruta nueva. Solo administradores. */
  @Roles('admin')
  @Post('planificar')
  planificar(@Body() dto: PlanificarRutaDto, @Req() req: any) {
    const actor =
      req.user?.preferred_username || req.user?.email || req.user?.sub || 'api';
    return this.rutas.planificar(dto, actor);
  }
}
