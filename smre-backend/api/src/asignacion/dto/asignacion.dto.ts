import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class GenerarAsignacionDto {
  /** true: solo recintos ya habilitados; por defecto entran también pendientes y observados. */
  @IsOptional()
  @IsBoolean()
  soloHabilitados?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  minMesas?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  maxMesas?: number;
}

/** Filas {codigo, mesas} del archivo de mesas por recinto (lotes de hasta 1000). */
export class ImportarMesasDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @IsObject({ each: true })
  filas: Array<{ codigo?: unknown; mesas?: unknown }>;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  filaInicial?: number;
}

export class IntercambiarDto {
  @IsUUID()
  notarioA: string;

  @IsUUID()
  notarioB: string;
}

export class MoverMesaDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  mesaId: number;

  @IsUUID()
  notarioId: string;
}
