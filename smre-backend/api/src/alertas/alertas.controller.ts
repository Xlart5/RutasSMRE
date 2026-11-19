import { Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { AlertasService } from './alertas.service';

@Controller('alertas')
export class AlertasController {
  constructor(private readonly alertasService: AlertasService) {}

  @Get()
  async listar(@Query('estado') estado?: string) {
    return this.alertasService.listar(estado);
  }

  @Patch(':id/cerrar')
  async cerrar(@Param('id') id: string) {
    return this.alertasService.cerrar(Number(id));
  }
}
