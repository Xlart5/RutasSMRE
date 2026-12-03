import { Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { RateLimit, RateLimitGuard } from '../auth/rate-limit.guard';
import { AlertasService } from './alertas.service';
import { CrearAlertaDto } from './dto/crear-alerta.dto';

@Controller('alertas')
export class AlertasController {
  constructor(private readonly alertasService: AlertasService) {}

  @Roles('admin', 'monitor')
  @Get()
  async listar(@Query('estado') estado?: string) {
    return this.alertasService.listar(estado);
  }

  /** SOS u observación enviada desde la app del chofer. */
  @Roles('chofer', 'monitor', 'admin')
  @UseGuards(RateLimitGuard)
  @RateLimit(30)
  @Post()
  async crear(@Body() dto: CrearAlertaDto, @Req() req: any) {
    if (req?.user?.tipo === 'dispositivo' && req.user.sub !== dto.choferId) {
      throw new ForbiddenException(
        'El token del dispositivo no corresponde al choferId enviado',
      );
    }
    return this.alertasService.registrarManual(dto);
  }

  @Roles('admin', 'monitor')
  @Patch(':id/cerrar')
  async cerrar(@Param('id', ParseIntPipe) id: number) {
    return this.alertasService.cerrar(id);
  }
}
