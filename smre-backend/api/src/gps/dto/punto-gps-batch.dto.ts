import { Type } from 'class-transformer';
import { IsArray, ValidateNested } from 'class-validator';
import { PuntoGpsDto } from './punto-gps.dto';

export class PuntoGpsBatchDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PuntoGpsDto)
  puntos: PuntoGpsDto[];
}
