import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { PuntoGpsDto } from './punto-gps.dto';

/** Tope de puntos por lote: evita que un cliente bloquee la API. */
export const MAX_PUNTOS_POR_LOTE = 1000;

export class PuntoGpsBatchDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_PUNTOS_POR_LOTE)
  @ValidateNested({ each: true })
  @Type(() => PuntoGpsDto)
  puntos: PuntoGpsDto[];
}
