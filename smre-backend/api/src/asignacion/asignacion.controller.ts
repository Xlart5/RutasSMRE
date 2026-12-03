import { Body, Controller, Get, Param, ParseIntPipe, Post, Req, Res } from '@nestjs/common';
import { Response } from 'express';
import { Roles } from '../auth/roles.decorator';
import { AsignacionService } from './asignacion.service';
import {
  GenerarAsignacionDto,
  ImportarMesasDto,
  IntercambiarDto,
  MoverMesaDto,
} from './dto/asignacion.dto';

const actor = (req: any) => req.user?.preferred_username || 'sistema';

/** Asignación de mesas (maletas) a notarios por cercanía al domicilio. */
@Controller('asignacion')
export class AsignacionController {
  constructor(private readonly asignacion: AsignacionService) {}

  @Roles('admin', 'monitor')
  @Get('preparacion')
  preparacion() {
    return this.asignacion.preparacion();
  }

  @Roles('admin')
  @Post('mesas/importar')
  importarMesas(@Body() dto: ImportarMesasDto) {
    return this.asignacion.importarMesas(dto);
  }

  @Roles('admin')
  @Post('mesas/generar')
  generarMesas() {
    return this.asignacion.generarMesas();
  }

  @Roles('admin')
  @Post('generar')
  generar(@Body() dto: GenerarAsignacionDto, @Req() req: any) {
    return this.asignacion.generar(dto, actor(req));
  }

  @Roles('admin', 'monitor')
  @Get('lotes')
  lotes() {
    return this.asignacion.lotes();
  }

  @Roles('admin', 'monitor')
  @Get('lotes/:id')
  lote(@Param('id', ParseIntPipe) id: number) {
    return this.asignacion.lote(id);
  }

  @Roles('admin', 'monitor')
  @Get('lotes/:id/mapa')
  mapa(@Param('id', ParseIntPipe) id: number) {
    return this.asignacion.mapa(id);
  }

  @Roles('admin', 'monitor')
  @Get('lotes/:id/export.csv')
  async exportar(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const csv = await this.asignacion.exportarCsv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="asignacion-${id}.csv"`);
    res.send(csv);
  }

  @Roles('admin')
  @Post('lotes/:id/intercambiar')
  intercambiar(@Param('id', ParseIntPipe) id: number, @Body() dto: IntercambiarDto) {
    return this.asignacion.intercambiar(id, dto);
  }

  @Roles('admin')
  @Post('lotes/:id/mover-mesa')
  moverMesa(@Param('id', ParseIntPipe) id: number, @Body() dto: MoverMesaDto) {
    return this.asignacion.moverMesa(id, dto);
  }

  @Roles('admin')
  @Post('lotes/:id/confirmar')
  confirmar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.asignacion.confirmar(id, actor(req));
  }

  @Roles('admin')
  @Post('lotes/:id/descartar')
  descartar(@Param('id', ParseIntPipe) id: number) {
    return this.asignacion.descartar(id);
  }

  @Roles('admin')
  @Post('lotes/:id/revertir')
  revertir(@Param('id', ParseIntPipe) id: number) {
    return this.asignacion.revertir(id);
  }
}
