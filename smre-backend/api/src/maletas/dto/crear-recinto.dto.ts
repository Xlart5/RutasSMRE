import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

export class CrearRecintoDto {
  /** Si se omite, el servidor genera un código REC-<año>-XXXXX. */
  @IsOptional()
  @IsString()
  @Length(2, 40)
  codigo?: string;

  @IsString()
  @Length(2, 160)
  nombre: string;

  @IsOptional()
  @IsString()
  @Length(0, 240)
  direccion?: string;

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
  @IsIn(['recinto', 'cdl'])
  tipo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  circunscripcion?: number;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  municipio?: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  provincia?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}
