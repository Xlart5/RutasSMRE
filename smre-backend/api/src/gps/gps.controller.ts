import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { GpsService } from './gps.service';
import { PuntoGpsDto } from './dto/punto-gps.dto';
import { PuntoGpsBatchDto } from './dto/punto-gps-batch.dto';

@Controller('gps')
export class GpsController {
  constructor(private readonly gpsService: GpsService) {}

  /**
   * Un dispositivo autenticado solo puede enviar puntos con su propio
   * choferId: evita suplantaciones desde la app móvil.
   */
  private validarChofer(req: any, choferId: string) {
    if (req?.user?.tipo === 'dispositivo' && req.user.sub !== choferId) {
      throw new ForbiddenException(
        'El token del dispositivo no corresponde al choferId enviado',
      );
    }
  }

  /** Recibe un punto GPS individual (tiempo real) */
  @Post('punto')
  async punto(@Body() dto: PuntoGpsDto, @Req() req: any) {
    this.validarChofer(req, dto.choferId);
    return this.gpsService.insertar(dto);
  }

  /** Recibe un lote de puntos acumulados offline */
  @Post('batch')
  async batch(@Body() dto: PuntoGpsBatchDto, @Req() req: any) {
    for (const punto of dto.puntos) {
      this.validarChofer(req, punto.choferId);
    }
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
    @Query('choferId', new ParseUUIDPipe()) choferId: string,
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
