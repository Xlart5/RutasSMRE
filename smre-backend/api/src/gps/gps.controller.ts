import { Body, Controller, Get, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { GpsService } from './gps.service';
import { PuntoGpsDto } from './dto/punto-gps.dto';
import { PuntoGpsBatchDto } from './dto/punto-gps-batch.dto';

@Controller('gps')
export class GpsController {
  constructor(private readonly gpsService: GpsService) {}

  /** Recibe un punto GPS individual (tiempo real) */
  @Post('punto')
  async punto(@Body() dto: PuntoGpsDto) {
    return this.gpsService.insertar(dto);
  }

  /** Recibe un lote de puntos acumulados offline */
  @Post('batch')
  async batch(@Body() dto: PuntoGpsBatchDto) {
    return this.gpsService.insertarLote(dto.puntos);
  }

  /** Lista de rutas con actividad (selector de historial) */
  @Get('rutas')
  async rutas(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.gpsService.listarRutas(desde, hasta);
  }

  /** Lista de choferes con actividad (auditoría por conductor) */
  @Get('choferes')
  async choferes(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.gpsService.listarChoferes(desde, hasta);
  }

  /** Puntos de un recorrido ordenados cronológicamente */
  @Get('historial')
  async historial(@Query() q: any) {
    return this.gpsService.historial(q);
  }

  /**
   * Regresión lineal (MCO) del chofer: ETA a la distancia meta, minuto crítico
   * de batería (15 %) y tendencia de velocidad.
   */
  @Get('regresion')
  async regresion(
    @Query('choferId', new ParseUUIDPipe({ version: '4' })) choferId: string,
    @Query('distanciaMetaKm') distanciaMetaKm?: string,
  ) {
    return this.gpsService.calcularRegresion(
      choferId,
      Number(distanciaMetaKm) || 30,
    );
  }

  /** Exportación CSV del recorrido filtrado */
  @Get('export.csv')
  async exportar(@Query() q: any, @Res() res: any) {
    const csv = await this.gpsService.exportarCsv(q);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="historial_smre.csv"',
    );
    // BOM para que Excel reconozca UTF-8
    res.send('\uFEFF' + csv);
  }
}
