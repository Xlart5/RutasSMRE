import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { AnaliticaService } from './analitica.service';

@Roles('admin', 'monitor')
@Controller('analitica')
export class AnaliticaController {
  constructor(private readonly analitica: AnaliticaService) {}

  /**
   * Regresión lineal de un chofer: tendencia de velocidad, tiempo estimado
   * hasta la parada y predicción de la próxima posición.
   */
  @Get('regresion/:choferId')
  regresion(
    @Param('choferId', new ParseUUIDPipe({ version: '4' })) choferId: string,
    @Query('ventana') ventana?: string,
    @Query('horizonte') horizonte?: string,
  ) {
    return this.analitica.regresionChofer(
      choferId,
      Number(ventana) || 60,
      Number(horizonte) || 30,
    );
  }

  /** Ranking de tendencia de velocidad de todos los choferes activos. */
  @Get('tendencias')
  tendencias(
    @Query('minutos') minutos?: string,
    @Query('minMuestra') minMuestra?: string,
  ) {
    return this.analitica.tendencias(
      Number(minutos) || 60,
      Number(minMuestra) || 5,
    );
  }
}
