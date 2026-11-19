import { Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class RecintoDto {
  @IsString()
  @Length(2, 40)
  codigo: string;

  @IsString()
  @Length(2, 160)
  nombre: string;

  @IsOptional()
  @IsString()
  @Length(0, 240)
  direccion?: string;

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
}

export class CrearMaletaDto {
  @IsOptional()
  @IsString()
  @Length(3, 80)
  codigoQr?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => RecintoDto)
  recinto?: RecintoDto;

  @IsOptional()
  @IsUUID('4')
  rutaId?: string;

  @IsOptional()
  @IsUUID('4')
  choferId?: string;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  descripcion?: string;
}
