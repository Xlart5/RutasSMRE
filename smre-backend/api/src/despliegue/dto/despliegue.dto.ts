import { Type } from 'class-transformer';
import { IsNumber, Max, Min } from 'class-validator';

/** Posición del notario al iniciar el recorrido (debe estar en el CDL). */
export class IniciarViajeDto {
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lon: number;
}
