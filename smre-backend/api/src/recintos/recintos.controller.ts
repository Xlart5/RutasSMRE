import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { Roles } from '../auth/roles.decorator';
import {
  CambiarMesasRecintoDto,
  DepurarRecintoDto,
  HabilitarRecintoDto,
  ReasignarRecintoDto,
  VerificarRecintoDto,
} from './dto/recinto.dto';
import { RecintosService } from './recintos.service';

const entero = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
const actor = (req: any) => req.user?.preferred_username || 'sistema';

/** Verificación (notarios) y depuración (administración) de recintos electorales. */
@Controller('recintos')
export class RecintosController {
  constructor(private readonly recintos: RecintosService) {}

  @Roles('admin', 'monitor')
  @Get()
  listar(
    @Query('q') q?: string,
    @Query('estado') estado?: string,
    @Query('circunscripcion') circunscripcion?: string,
    @Query('municipio') municipio?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.recintos.listar({
      q,
      estado,
      municipio,
      circunscripcion: entero(circunscripcion),
      page: entero(page),
      limit: entero(limit),
    });
  }

  @Roles('admin', 'monitor')
  @Get('resumen')
  resumen() {
    return this.recintos.resumen();
  }

  @Roles('admin', 'monitor')
  @Get('mapa')
  mapa() {
    return this.recintos.mapa();
  }

  @Roles('admin', 'monitor', 'chofer')
  @Get('checklist')
  checklist() {
    return this.recintos.checklist();
  }

  /** App del notario: su recinto asignado y su última verificación. */
  @Roles('chofer')
  @Get('mi-recinto')
  miRecinto(@Req() req: any) {
    return this.recintos.miRecinto(req.user?.sub);
  }

  @Roles('admin', 'monitor')
  @Get('verificaciones/:vid/fotos/:n')
  async foto(
    @Param('vid', ParseIntPipe) vid: number,
    @Param('n', ParseIntPipe) n: number,
    @Res() res: Response,
  ) {
    const { buffer, mime } = await this.recintos.foto(vid, n);
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }

  @Roles('admin', 'monitor')
  @Get(':id')
  detalle(@Param('id', ParseIntPipe) id: number) {
    return this.recintos.detalle(id);
  }

  @Roles('admin')
  @Get(':id/sugerencias')
  sugerencias(@Param('id', ParseIntPipe) id: number) {
    return this.recintos.sugerencias(id);
  }

  /** El notario verifica su recinto en el lugar (multipart, hasta 5 fotos). */
  @Roles('chofer')
  @Post(':id/verificacion')
  @UseInterceptors(
    FilesInterceptor('fotos', 5, { limits: { fileSize: 12 * 1024 * 1024 } }),
  )
  verificar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VerificarRecintoDto,
    @Req() req: any,
    @UploadedFiles() fotos?: Express.Multer.File[],
  ) {
    return this.recintos.verificar(id, req.user?.sub, dto, fotos ?? []);
  }

  @Roles('admin')
  @Post(':id/habilitar')
  habilitar(@Param('id', ParseIntPipe) id: number, @Body() dto: HabilitarRecintoDto, @Req() req: any) {
    return this.recintos.habilitar(id, dto, actor(req));
  }

  @Roles('admin')
  @Post(':id/depurar')
  depurar(@Param('id', ParseIntPipe) id: number, @Body() dto: DepurarRecintoDto, @Req() req: any) {
    return this.recintos.depurar(id, dto, actor(req));
  }

  @Roles('admin')
  @Post(':id/reasignar')
  reasignar(@Param('id', ParseIntPipe) id: number, @Body() dto: ReasignarRecintoDto, @Req() req: any) {
    return this.recintos.reasignar(id, dto, actor(req));
  }

  /** Cantidad de maletas (mesas) que recibe el recinto. */
  @Roles('admin')
  @Patch(':id/mesas')
  cambiarMesas(@Param('id', ParseIntPipe) id: number, @Body() dto: CambiarMesasRecintoDto, @Req() req: any) {
    return this.recintos.cambiarMesas(id, dto.numMesas, actor(req));
  }
}
