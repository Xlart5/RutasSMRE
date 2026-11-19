import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { Roles } from '../auth/roles.decorator';
import { CrearMaletaDto } from './dto/crear-maleta.dto';
import { EventoMaletaDto } from './dto/evento-maleta.dto';
import { ValidarQrDto } from './dto/validar-qr.dto';
import { MaletasService } from './maletas.service';

@Controller('maletas')
export class MaletasController {
  constructor(private readonly maletas: MaletasService) {}

  /** Crea una maleta y, opcionalmente, su recinto destino. Solo admin. */
  @Roles('admin')
  @Post()
  crear(@Body() dto: CrearMaletaDto, @Req() req: any) {
    return this.maletas.crear(dto, req.user?.preferred_username || 'sistema');
  }

  /** Lista maletas con filtros por estado, ruta o texto. */
  @Get()
  listar(
    @Query('estado') estado?: string,
    @Query('rutaId') rutaId?: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    return this.maletas.listar({ estado, rutaId, q, limit: Number(limit) });
  }

  /** KPIs de trazabilidad (antes de :codigo para evitar colisión). */
  @Get('estadisticas')
  estadisticas() {
    return this.maletas.estadisticas();
  }

  /** Valida la firma del QR y devuelve la maleta y el siguiente paso. */
  @Post('validar')
  validar(@Body() dto: ValidarQrDto) {
    return this.maletas.validar(dto);
  }

  /** Detalle con bitácora de eventos. */
  @Get(':codigo')
  detalle(@Param('codigo') codigo: string) {
    return this.maletas.detalle(codigo.toUpperCase());
  }

  /** Imagen PNG del QR firmado. */
  @Get(':codigo/qr')
  async qr(@Param('codigo') codigo: string, @Res() res: Response) {
    const png = await this.maletas.qrPng(codigo.toUpperCase());
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `inline; filename="QR-${codigo}.png"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(png);
  }

  /** Registra entrega/recojo/verificación con acta opcional (multipart). */
  @Roles('monitor', 'admin')
  @Post(':codigo/evento')
  @UseInterceptors(
    FileInterceptor('foto', { limits: { fileSize: 12 * 1024 * 1024 } }),
  )
  registrar(
    @Param('codigo') codigo: string,
    @Body() dto: EventoMaletaDto,
    @Req() req: any,
    @UploadedFile() foto?: Express.Multer.File,
  ) {
    return this.maletas.registrarEvento(
      codigo.toUpperCase(),
      dto,
      req.user?.preferred_username || 'sistema',
      foto,
    );
  }

  /** Descarga/visualiza el acta de entrega o recojo. */
  @Get(':codigo/acta')
  async acta(
    @Param('codigo') codigo: string,
    @Query('tipo') tipo: string,
    @Res() res: Response,
  ) {
    const t = tipo === 'recojo' ? 'recojo' : 'entrega';
    const { buffer, mime } = await this.maletas.obtenerActa(
      codigo.toUpperCase(),
      t,
    );
    res.setHeader('Content-Type', mime);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="acta-${t}-${codigo}"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }
}
