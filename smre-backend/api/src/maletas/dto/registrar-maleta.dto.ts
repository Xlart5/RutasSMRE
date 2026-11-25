import { Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

/**
 * Primer escaneo en el CDL. La geocerca es obligatoria: el servidor rechaza
 * el registro si el teléfono está a más de 300 m del CDL.
 */
export class RegistrarMaletaDto {
  @IsString()
  @Length(3, 400)
  payload: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cdlId?: number;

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
  @Length(0, 300)
  descripcion?: string;

  @IsOptional()
  @IsString()
  @Length(0, 30)
  transporte?: string;
}
