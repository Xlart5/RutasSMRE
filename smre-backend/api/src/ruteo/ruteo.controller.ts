import { Body, Controller, Get, Param, ParseIntPipe, Post, Req, Res } from '@nestjs/common';
import { Response } from 'express';
import { Roles } from '../auth/roles.decorator';
import { CambiarVehiculoDto, ConfirmarRuteoDto, GenerarRuteoDto, MoverNotarioDto } from './dto/ruteo.dto';
import { RuteoService } from './ruteo.service';

const actor = (req: any) => req.user?.preferred_username || 'sistema';

/** Generación automática de rutas: vehículos, notarios y maletas. */
@Controller('ruteo')
export class RuteoController {
  constructor(private readonly ruteo: RuteoService) {}

  @Roles('admin', 'monitor')
  @Get('preparacion')
  preparacion() {
    return this.ruteo.preparacion();
  }

  @Roles('admin')
  @Post('generar')
  generar(@Body() dto: GenerarRuteoDto, @Req() req: any) {
    return this.ruteo.generar(dto, actor(req));
  }

  @Roles('admin', 'monitor')
  @Get('lotes')
  lotes() {
    return this.ruteo.lotes();
  }

  @Roles('admin', 'monitor')
  @Get('lotes/:id')
  lote(@Param('id', ParseIntPipe) id: number) {
    return this.ruteo.lote(id);
  }

  @Roles('admin', 'monitor')
  @Get('lotes/:id/geometrias')
  geometrias(@Param('id', ParseIntPipe) id: number) {
    return this.ruteo.geometrias(id);
  }

  @Roles('admin', 'monitor')
  @Get('lotes/:id/export.csv')
  async exportar(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const csv = await this.ruteo.exportarCsv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rutas-${id}.csv"`);
    res.send(csv);
  }

  @Roles('admin')
  @Post('lotes/:id/mover')
  mover(@Param('id', ParseIntPipe) id: number, @Body() dto: MoverNotarioDto) {
    return this.ruteo.mover(id, dto);
  }

  @Roles('admin')
  @Post('lotes/:id/cambiar-vehiculo')
  cambiarVehiculo(@Param('id', ParseIntPipe) id: number, @Body() dto: CambiarVehiculoDto) {
    return this.ruteo.cambiarVehiculo(id, dto);
  }

  @Roles('admin')
  @Post('lotes/:id/confirmar')
  confirmar(@Param('id', ParseIntPipe) id: number, @Body() dto: ConfirmarRuteoDto, @Req() req: any) {
    return this.ruteo.confirmar(id, dto, actor(req));
  }

  @Roles('admin')
  @Post('lotes/:id/descartar')
  descartar(@Param('id', ParseIntPipe) id: number) {
    return this.ruteo.descartar(id);
  }

  @Roles('admin')
  @Post('lotes/:id/revertir')
  revertir(@Param('id', ParseIntPipe) id: number) {
    return this.ruteo.revertir(id);
  }
}
