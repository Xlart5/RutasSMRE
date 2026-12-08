import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import {
  ActualizarNotarioDto,
  CrearNotarioDto,
  ImportarNotariosDto,
  EmitirCodigosDto,
} from './dto/notario.dto';
import { NotariosService } from './notarios.service';

const uuid = new ParseUUIDPipe();
const entero = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
const booleano = (v?: string) =>
  v === 'true' ? true : v === 'false' ? false : undefined;

/** Notarios electorales: registro, consulta e importación masiva. */
@Controller('notarios')
export class NotariosController {
  constructor(private readonly notarios: NotariosService) {}

  @Roles('admin', 'monitor')
  @Get()
  listar(
    @Query('q') q?: string,
    @Query('provincia') provincia?: string,
    @Query('municipio') municipio?: string,
    @Query('estado') estado?: string,
    @Query('recintoId') recintoId?: string,
    @Query('circunscripcion') circunscripcion?: string,
    @Query('sinDomicilio') sinDomicilio?: string,
    @Query('conApp') conApp?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notarios.listar({
      q,
      provincia,
      municipio,
      estado,
      recintoId: entero(recintoId),
      circunscripcion: entero(circunscripcion),
      sinDomicilio: sinDomicilio === 'true',
      conApp: booleano(conApp),
      page: entero(page),
      limit: entero(limit),
    });
  }

  /** KPIs (antes de :id para evitar colisión de rutas). */
  @Roles('admin', 'monitor')
  @Get('resumen')
  resumen() {
    return this.notarios.resumen();
  }

  @Roles('admin', 'monitor')
  @Get('mapa')
  mapa() {
    return this.notarios.mapa();
  }

  @Roles('admin')
  @Post('importar')
  importar(@Body() dto: ImportarNotariosDto, @Req() req: any) {
    return this.notarios.importar(dto, req.user?.preferred_username || 'sistema');
  }

  @Roles('admin', 'monitor')
  @Get(':id')
  obtener(@Param('id', uuid) id: string) {
    return this.notarios.obtener(id);
  }

  @Roles('admin')
  @Post()
  crear(@Body() dto: CrearNotarioDto, @Req() req: any) {
    return this.notarios.crear(dto, req.user?.preferred_username || 'sistema');
  }

  @Roles('admin')
  @Patch(':id')
  actualizar(@Param('id', uuid) id: string, @Body() dto: ActualizarNotarioDto) {
    return this.notarios.actualizar(id, dto);
  }

  @Roles('admin')
  @Delete(':id')
  darDeBaja(@Param('id', uuid) id: string) {
    return this.notarios.darDeBaja(id);
  }

  /** Código de activación de un notario (se muestra una sola vez). */
  @Roles('admin')
  @Post(':id/codigo-activacion')
  codigoActivacion(@Param('id', uuid) id: string) {
    return this.notarios.emitirCodigoActivacion(id);
  }

  /**
   * Códigos para todos los notarios sin celular vinculado, para imprimir y
   * entregar. Con `soloSinCodigo` no reemplaza los ya entregados.
   */
  @Roles('admin')
  @Post('codigos-activacion')
  codigosActivacion(@Body() body: EmitirCodigosDto) {
    return this.notarios.emitirCodigosPendientes(body?.soloSinCodigo !== false);
  }

  @Roles('admin')
  @Post(':id/desvincular-app')
  desvincularApp(@Param('id', uuid) id: string) {
    return this.notarios.desvincularApp(id);
  }
}
