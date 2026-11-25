import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

/**
 * Escaneo de una línea del CDL. `registro` = armado de maletas (días antes);
 * `despacho` = salida del CDL y puesta «en camino» el día de elecciones.
 */
export class EscanearCdlDto {
  @IsIn(['registro', 'despacho'])
  modo: string;

  @IsString()
  @Length(3, 400)
  payload: string;

  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitud: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitud: number;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  recintoCodigo?: string;

  @IsOptional()
  @IsString()
  @Length(0, 30)
  transporte?: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  descripcion?: string;
}
