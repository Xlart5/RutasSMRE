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
  async listar(
    @Query('estado') estado?: string,
    @Query('circunscripcion') circunscripcion?: string,
    @Query('provincia') provincia?: string,
    @Query('municipio') municipio?: string,
    @Query('chofer') chofer?: string,
    @Query('limite') limite?: string,
  ) {
    return this.alertasService.listar({
      estado: estado === 'abierta' || estado === 'cerrada' ? estado : undefined,
      circunscripcion: circunscripcion ? Number(circunscripcion) : undefined,
      provincia: provincia?.trim() || undefined,
      municipio: municipio?.trim() || undefined,
      chofer: /^[0-9a-f-]{36}$/i.test(chofer ?? '') ? chofer : undefined,
      limite: limite ? Number(limite) : undefined,
    });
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
