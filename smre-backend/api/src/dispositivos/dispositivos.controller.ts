import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { RateLimitGuard } from '../auth/rate-limit.guard';
import { DispositivosService } from './dispositivos.service';
import { AccesoDispositivoDto } from './dto/acceso-dispositivo.dto';
import { RegistrarDispositivoDto } from './dto/registrar-dispositivo.dto';

@Controller('dispositivos')
export class DispositivosController {
  constructor(private readonly dispositivos: DispositivosService) {}

  /**
   * Alta pública del dispositivo. El cuerpo incluye el IMEI; el servidor
   * responde con el token del dispositivo (JWT HS256, 30 días).
   */
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('registrar')
  @HttpCode(201)
  registrar(@Body() dto: RegistrarDispositivoDto) {
    return this.dispositivos.registrar(dto);
  }

  /** Recupera el token desde el mismo teléfono ya registrado. */
  @Public()
  @UseGuards(RateLimitGuard)
  @Post('acceso')
  @HttpCode(200)
  acceder(@Body() dto: AccesoDispositivoDto) {
    return this.dispositivos.acceder(dto);
  }

  /** Listado para el panel de administración. */
  @Roles('admin', 'monitor')
  @Get()
  listar() {
    return this.dispositivos.listar();
  }
}
