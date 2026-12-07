import { Body, Controller, Get, Post, Put, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { DespliegueService } from './despliegue.service';
import { IniciarViajeDto } from './dto/despliegue.dto';
import { ActualizarPlazosDto } from './dto/plazos.dto';
import { PlazosService } from './plazos.service';

/** Día de despliegue: app del notario y mapa en vivo del centro de monitoreo. */
@Controller('despliegue')
export class DespliegueController {
  constructor(
    private readonly despliegue: DespliegueService,
    private readonly plazos: PlazosService,
  ) {}

  /** Panel: plazos de la jornada y cuántas alertas de plazo están abiertas. */
  @Roles('admin', 'monitor')
  @Get('plazos')
  obtenerPlazos() {
    return this.plazos.obtener();
  }

  /** Panel: fija los límites de llegada y retorno y las tolerancias. */
  @Roles('admin')
  @Put('plazos')
  actualizarPlazos(@Body() dto: ActualizarPlazosDto, @Req() req: any) {
    return this.plazos.actualizar(dto, req.user?.preferred_username || 'sistema');
  }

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

  /**
   * Panel: rutas de los vehículos que pasan por una circunscripción,
   * provincia o municipio, con su trazado y los notarios que van en cada una.
   * Sin filtro devuelve solo las zonas disponibles.
   */
  @Roles('admin', 'monitor')
  @Get('rutas-mapa')
  rutasMapa(
    @Query('circunscripcion') circunscripcion?: string,
    @Query('provincia') provincia?: string,
    @Query('municipio') municipio?: string,
    @Query('ruta') ruta?: string,
    @Query('todas') todas?: string,
  ) {
    return this.despliegue.rutasMapa({
      ruta: /^[0-9a-f-]{36}$/i.test(ruta ?? '') ? ruta : undefined,
      circunscripcion: circunscripcion ? Number(circunscripcion) : undefined,
      provincia: provincia?.trim() || undefined,
      municipio: municipio?.trim() || undefined,
      todas: todas === '1' || todas === 'true',
    });
  }
}
