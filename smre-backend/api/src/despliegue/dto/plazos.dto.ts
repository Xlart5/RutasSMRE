import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Plazos de la jornada. Un campo que no se envía queda como estaba; un límite
 * enviado como null se borra (deja de vigilarse).
 */
export class ActualizarPlazosDto {
  /** Hora límite para que las maletas estén en su recinto (ISO 8601). */
  @IsOptional()
  @IsDateString()
  limiteLlegada?: string | null;

  /** Hora límite para que las maletas vuelvan al CDL (ISO 8601). */
  @IsOptional()
  @IsDateString()
  limiteRetorno?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(240)
  toleranciaSalidaMin?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(240)
  margenRiesgoMin?: number;
}
