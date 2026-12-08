import { SinHtml } from '../../common/sin-html';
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
  'salida_cdl',
  'en_camino',
  'llegada_recinto',
  'salida_recinto',
  'llegada_cdl',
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

  /** Recinto escaneado/asignado. En `en_camino` define el destino. */
  @IsOptional()
  @IsString()
  @Length(0, 40)
  recintoCodigo?: string;

  /** CDL de respaldo si la maleta aún no lo tiene asociado. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  cdlId?: number;

  /** bus | vehiculo | a_pie | otro */
  @IsOptional()
  @IsString()
  @Length(0, 30)
  @SinHtml()
  transporte?: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  @SinHtml()
  observaciones?: string;

  /**
   * Hora real del escaneo según el celular (milisegundos Unix o ISO 8601).
   * Un escaneo hecho sin señal se envía al recuperarla: sin este dato quedaría
   * con la hora de la sincronización.
   */
  @IsOptional()
  @IsString()
  @Length(1, 40)
  capturadoEn?: string;
}
