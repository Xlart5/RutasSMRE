import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { RateLimit, RateLimitGuard } from '../auth/rate-limit.guard';
import { GpsService } from './gps.service';
import { desfaseReloj } from '../common/hora';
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

  /** Evita que una fecha inválida llegue a PostgreSQL y produzca un 500. */
  private validarFechas(q: { desde?: string; hasta?: string }) {
    for (const [campo, valor] of [
      ['desde', q.desde],
      ['hasta', q.hasta],
    ] as const) {
      if (valor && Number.isNaN(Date.parse(valor))) {
        throw new BadRequestException(`${campo} no es una fecha válida`);
      }
    }
  }

  /** Recibe un punto GPS individual (tiempo real) */
  @Roles('chofer', 'admin', 'monitor')
  @UseGuards(RateLimitGuard)
  @RateLimit(120)
  @Post('punto')
  async punto(@Body() dto: PuntoGpsDto, @Req() req: any) {
    this.validarChofer(req, dto.choferId);
    return this.gpsService.insertar(dto, desfaseReloj(req));
  }

  /** Recibe un lote de puntos acumulados offline */
  @Roles('chofer', 'admin', 'monitor')
  @UseGuards(RateLimitGuard)
  @RateLimit(30)
  @Post('batch')
  async batch(@Body() dto: PuntoGpsBatchDto, @Req() req: any) {
    for (const punto of dto.puntos) {
      this.validarChofer(req, punto.choferId);
    }
    return this.gpsService.insertarLote(dto.puntos, desfaseReloj(req));
  }

  /** Lista de rutas con actividad (selector de historial) */
  @Roles('admin', 'monitor')
  @Get('rutas')
  async rutas(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    this.validarFechas({ desde, hasta });
    return this.gpsService.listarRutas(desde, hasta);
  }

  /** Lista de choferes con actividad (auditoría por conductor) */
  @Roles('admin', 'monitor')
  @Get('choferes')
  async choferes(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    this.validarFechas({ desde, hasta });
    return this.gpsService.listarChoferes(desde, hasta);
  }

  /** Puntos de un recorrido ordenados cronológicamente */
  @Roles('admin', 'monitor')
  @Get('historial')
  async historial(@Query() q: any) {
    this.validarFechas(q);
    return this.gpsService.historial(q);
  }

  /**
   * Regresión lineal (MCO) del chofer: ETA a la distancia meta, minuto crítico
   * de batería (15 %) y tendencia de velocidad.
   */
  @Roles('admin', 'monitor')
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
  @Roles('admin', 'monitor')
  @Get('export.csv')
  async exportar(@Query() q: any, @Res() res: any) {
    this.validarFechas(q);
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
