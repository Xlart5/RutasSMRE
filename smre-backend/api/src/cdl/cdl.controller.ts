import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { RateLimitGuard } from '../auth/rate-limit.guard';
import { CdlService } from './cdl.service';
import { CrearOperadorCdlDto } from './dto/crear-operador-cdl.dto';
import { RegistrarDispositivoCdlDto } from './dto/registrar-dispositivo-cdl.dto';
import { AccesoCdlDto } from './dto/acceso-cdl.dto';
import { EscanearCdlDto } from './dto/escanear-cdl.dto';

/**
 * Operadores de CDL: registro (armado) y despacho de maletas electorales.
 * Rol `cdl`, independiente del responsable de maleta (`chofer`).
 */
@Controller('cdl')
export class CdlController {
  constructor(private readonly cdl: CdlService) {}

  // ---------------------------------------------------- administración (web)

  @Roles('admin')
  @Post('operadores')
  crearOperador(@Body() dto: CrearOperadorCdlDto, @Req() req: any) {
    return this.cdl.crearOperador(
      dto,
      req.user?.preferred_username || 'sistema',
    );
  }

  @Roles('admin', 'monitor')
  @Get('operadores')
  listarOperadores() {
    return this.cdl.listarOperadores();
  }

  @Roles('admin')
  @Delete('operadores/:id')
  desactivar(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.cdl.desactivarOperador(id);
  }

  /** La credencial original se muestra una sola vez; aquí se puede regenerar. */
  @Roles('admin')
  @Post('operadores/:id/credencial')
  regenerarCredencial(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.cdl.regenerarCredencial(id);
  }

  // -------------------------------------------------------------- dispositivo

  @Public()
  @UseGuards(RateLimitGuard)
  @Post('registrar')
  registrarDispositivo(@Body() dto: RegistrarDispositivoCdlDto) {
    return this.cdl.registrarDispositivo(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @Post('acceso')
  acceso(@Body() dto: AccesoCdlDto) {
    return this.cdl.acceso(dto);
  }

  @Roles('cdl')
  @Get('sesion')
  sesion(@Req() req: any) {
    const u = req.user ?? {};
    return {
      id: u.sub,
      nombre: u.nombre,
      carnet: u.carnet,
      linea: u.linea,
      circunscripcion: u.circunscripcion,
      cdlId: u.cdlId,
    };
  }

  /** Escaneo único: `registro` en armado, `despacho` el día de elecciones. */
  @Roles('cdl')
  @Post('escanear')
  escanear(@Body() dto: EscanearCdlDto, @Req() req: any) {
    return this.cdl.escanear(req.user?.sub, dto);
  }

  // ------------------------------------------------------------- monitoreo web

  @Roles('admin', 'monitor')
  @Get('escaneos')
  escaneos(
    @Query('linea') linea?: string,
    @Query('circunscripcion') circunscripcion?: string,
    @Query('estado') estado?: string,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    return this.cdl.listarEscaneos({
      linea,
      circunscripcion,
      estado,
      q,
      limit,
    });
  }

  @Roles('admin', 'monitor')
  @Get('resumen')
  resumen() {
    return this.cdl.resumen();
  }
}
