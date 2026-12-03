import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { DespliegueService } from './despliegue.service';
import { IniciarViajeDto } from './dto/despliegue.dto';

/** Día de despliegue: app del notario y mapa en vivo del centro de monitoreo. */
@Controller('despliegue')
export class DespliegueController {
  constructor(private readonly despliegue: DespliegueService) {}

  /** App del notario: su vehículo, su ruta y sus maletas. */
  @Roles('chofer')
  @Get('mi-viaje')
  miViaje(@Req() req: any) {
    return this.despliegue.miViaje(req.user?.sub);
  }

  /** App del notario: inicia el recorrido (todas sus maletas escaneadas, en el CDL). */
  @Roles('chofer')
  @Post('iniciar')
  iniciar(@Req() req: any, @Body() dto: IniciarViajeDto) {
    return this.despliegue.iniciar(req.user?.sub, dto);
  }

  /** Panel: última posición de cada notario, vehículos y alertas calculadas. */
  @Roles('admin', 'monitor')
  @Get('posiciones')
  posiciones() {
    return this.despliegue.posiciones();
  }
}
