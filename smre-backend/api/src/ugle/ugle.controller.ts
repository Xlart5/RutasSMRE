import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { GuardarModeloDto, GuardarVehiculoDto, ImportarVehiculosDto } from './dto/ugle.dto';
import { UgleService } from './ugle.service';

const entero = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
const actor = (req: any) => req.user?.preferred_username || 'sistema';

/** UGLE: catálogo de modelos y parque vehicular para el transporte electoral. */
@Controller('ugle')
export class UgleController {
  constructor(private readonly ugle: UgleService) {}

  /** Catálogo completo (unos 50 modelos): el panel filtra y autocompleta en el navegador. */
  @Roles('admin', 'monitor')
  @Get('modelos')
  modelos() {
    return this.ugle.modelos();
  }

  @Roles('admin')
  @Post('modelos')
  crearModelo(@Body() dto: GuardarModeloDto) {
    return this.ugle.crearModelo(dto);
  }

  @Roles('admin')
  @Patch('modelos/:id')
  actualizarModelo(@Param('id', ParseIntPipe) id: number, @Body() dto: GuardarModeloDto) {
    return this.ugle.actualizarModelo(id, dto);
  }

  @Roles('admin', 'monitor')
  @Get('vehiculos')
  listar(
    @Query('q') q?: string,
    @Query('tipo') tipo?: string,
    @Query('estado') estado?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.ugle.listar({ q, tipo, estado, page: entero(page), limit: entero(limit) });
  }

  @Roles('admin', 'monitor')
  @Get('resumen')
  resumen() {
    return this.ugle.resumen();
  }

  @Roles('admin')
  @Post('vehiculos/importar')
  importar(@Body() dto: ImportarVehiculosDto, @Req() req: any) {
    return this.ugle.importar(dto, actor(req));
  }

  @Roles('admin', 'monitor')
  @Get('vehiculos/:id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.ugle.obtener(id);
  }

  @Roles('admin')
  @Post('vehiculos')
  crear(@Body() dto: GuardarVehiculoDto, @Req() req: any) {
    return this.ugle.crear(dto, actor(req));
  }

  @Roles('admin')
  @Patch('vehiculos/:id')
  actualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: GuardarVehiculoDto) {
    return this.ugle.actualizar(id, dto);
  }

  @Roles('admin')
  @Delete('vehiculos/:id')
  darDeBaja(@Param('id', ParseIntPipe) id: number) {
    return this.ugle.darDeBaja(id);
  }
}
