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

export const TIPOS_EVENTO = [
  'entrega',
  'recojo',
  'verificacion',
  'observacion',
] as const;

export class EventoMaletaDto {
  @IsIn(TIPOS_EVENTO as unknown as string[])
  tipo: string;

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

  /** Recinto escaneado en campo; si no coincide con la maleta se rechaza. */
  @IsOptional()
  @IsString()
  @Length(0, 40)
  recintoCodigo?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  observaciones?: string;
}
