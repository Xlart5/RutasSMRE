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
import { CrearRecintoDto } from './dto/crear-recinto.dto';
import { EventoMaletaDto } from './dto/evento-maleta.dto';
import { ANTIGUEDAD_MAX_MALETA_MS, desfaseReloj, validarHora } from '../common/hora';
import { RegistrarMaletaDto } from './dto/registrar-maleta.dto';
import { ValidarQrDto } from './dto/validar-qr.dto';
import { HoraEvento, MaletasService } from './maletas.service';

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
  @Roles('admin', 'monitor')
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
  @Roles('admin', 'monitor')
  @Get('estadisticas')
  estadisticas() {
    return this.maletas.estadisticas();
  }

  /** CDL activos: lugares geocercados donde se registra y recibe la maleta. */
  @Get('cdl')
  cdls() {
    return this.maletas.listarCdls();
  }

  /** Catálogo de recintos electorales, filtrable por circunscripción. */
  @Get('recintos')
  recintos(
    @Query('q') q?: string,
    @Query('circunscripcion') circunscripcion?: string,
    @Query('limit') limit?: string,
  ) {
    return this.maletas.listarRecintos({
      q,
      circunscripcion: circunscripcion ? Number(circunscripcion) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /** Alta/actualización de recintos y CDL: solo el super administrador. */
  @Roles('admin')
  @Post('recintos')
  crearRecinto(@Body() dto: CrearRecintoDto, @Req() req: any) {
    return this.maletas.crearRecinto(
      dto,
      req.user?.preferred_username || 'sistema',
    );
  }

  /** Valida la firma del QR y devuelve la maleta y el siguiente paso. */
  @Post('validar')
  validar(@Body() dto: ValidarQrDto, @Req() req: any) {
    return this.maletas.validar(dto, req.user);
  }

  /**
   * Primer escaneo en el CDL: registra la maleta y la deja en estado
   * `registrada`. Exige estar dentro de los 300 m del CDL.
   */
  @Roles('monitor', 'admin', 'chofer')
  @Post('registrar')
  registrar(@Body() dto: RegistrarMaletaDto, @Req() req: any) {
    return this.maletas.registrarEnCdl(
      dto,
      req.user?.preferred_username || 'sistema',
    );
  }

  /** Detalle con bitácora de eventos. */
  @Roles('admin', 'monitor')
  @Get(':codigo')
  detalle(@Param('codigo') codigo: string) {
    return this.maletas.detalle(codigo.toUpperCase());
  }

  /** Imagen PNG del QR firmado. */
  @Roles('admin', 'monitor')
  @Get(':codigo/qr')
  async qr(@Param('codigo') codigo: string, @Res() res: Response) {
    const png = await this.maletas.qrPng(codigo.toUpperCase());
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `inline; filename="QR-${codigo}.png"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(png);
  }

  /** Avanza la cadena de estados con geocerca (multipart, acta opcional). */
  @Roles('monitor', 'admin', 'chofer')
  @Post(':codigo/evento')
  @UseInterceptors(
    FileInterceptor('foto', { limits: { fileSize: 12 * 1024 * 1024 } }),
  )
  registrarEvento(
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
      req.user,
      this.horaDelEscaneo(dto, req),
    );
  }

  /**
   * Hora real del escaneo: la que manda el celular, corregida con el desfase
   * de su reloj. Si no la manda o es imposible, se usa la hora del servidor y
   * queda anotado el motivo en la bitácora.
   */
  private horaDelEscaneo(dto: EventoMaletaDto, req: any): HoraEvento {
    if (!dto.capturadoEn) return { valor: null, origen: 'servidor' };
    const desfase = desfaseReloj(req);
    const v = validarHora(dto.capturadoEn, desfase, Date.now(), ANTIGUEDAD_MAX_MALETA_MS);
    if (!v.ok || !v.hora) return { valor: null, origen: 'servidor', motivo: v.motivo, capturadoEn: dto.capturadoEn };
    return {
      valor: v.hora,
      origen: v.corregida ? 'celular_corregida' : 'celular',
      desfaseSegundos: desfase ? Math.round(desfase / 1000) : 0,
      capturadoEn: dto.capturadoEn,
    };
  }

  /** Descarga/visualiza el acta de entrega o recojo. */
  @Roles('admin', 'monitor')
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
