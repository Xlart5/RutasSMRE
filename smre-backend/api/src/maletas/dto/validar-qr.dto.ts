import { Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

export class ValidarQrDto {
  @IsString()
  @Length(3, 400)
  payload: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitud?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitud?: number;

  /** CDL seleccionado en la app; si falta se usa el más cercano al GPS. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cdlId?: number;
}
