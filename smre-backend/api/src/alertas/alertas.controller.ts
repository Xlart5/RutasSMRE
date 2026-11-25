import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { AlertasService } from './alertas.service';
import { CrearAlertaDto } from './dto/crear-alerta.dto';

@Controller('alertas')
export class AlertasController {
  constructor(private readonly alertasService: AlertasService) {}

  @Get()
  async listar(@Query('estado') estado?: string) {
    return this.alertasService.listar(estado);
  }

  /** SOS u observación enviada desde la app del chofer. */
  @Roles('chofer', 'monitor', 'admin')
  @Post()
  async crear(@Body() dto: CrearAlertaDto, @Req() req: any) {
    if (req?.user?.tipo === 'dispositivo' && req.user.sub !== dto.choferId) {
      throw new ForbiddenException(
        'El token del dispositivo no corresponde al choferId enviado',
      );
    }
    return this.alertasService.registrarManual(dto);
  }

  @Patch(':id/cerrar')
  async cerrar(@Param('id') id: string) {
    return this.alertasService.cerrar(Number(id));
  }
}
