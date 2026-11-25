import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';

/** Alta de un operador de CDL (la hace el administrador desde el panel web). */
export class CrearOperadorCdlDto {
  @IsString()
  @Length(2, 80)
  nombre: string;

  @IsString()
  @Length(4, 30)
  carnet: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  linea: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  circunscripcion: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  cdlId: number;
}
