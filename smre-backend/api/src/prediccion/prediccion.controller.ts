import { Controller, Get, Param, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { PrediccionService } from './prediccion.service';
import { TipoEleccion } from './datos-maletas';

@Roles('admin', 'monitor')
@Controller('prediccion')
export class PrediccionController {
  constructor(private readonly prediccion: PrediccionService) {}

  /**
   * Modelo de predicción de maletas electorales.
   *
   * Sin parámetros devuelve los dos escenarios por defecto (generales 2030 y
   * subnacionales 2031). Con `?anio=2035&tipo=general` recalcula el escenario
   * solicitado sobre el mismo modelo validado.
   */
  @Get('maletas')
  maletas(@Query('anio') anio?: string, @Query('tipo') tipo?: string) {
    const tipos: TipoEleccion[] = ['general', 'subnacional', 'judicial'];
    const t = tipos.includes(tipo as TipoEleccion)
      ? (tipo as TipoEleccion)
      : undefined;
    const a = Number(anio);
    return this.prediccion.obtener(
      Number.isFinite(a) && a >= 2027 && a <= 2100 ? a : undefined,
      t,
    );
  }

  /** Detalle de un municipio: serie histórica, ajuste MCO y predicciones. */
  @Get('maletas/:municipio')
  municipio(@Param('municipio') municipio: string) {
    return this.prediccion.municipio(decodeURIComponent(municipio));
  }
}
