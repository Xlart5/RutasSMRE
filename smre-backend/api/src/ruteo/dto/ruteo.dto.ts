import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsUUID, Max, Min, ValidateIf } from 'class-validator';

export class GenerarRuteoDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cdlId: number;

  /** Maletas que se acomodan en cada asiento libre (por defecto, config_logistica). */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(4)
  maletasPorAsientoLibre?: number;

  /** Desvío máximo (km) para sumar un recinto a una ruta. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(300)
  desvioMaxKm?: number;
}

export class MoverNotarioDto {
  @IsUUID()
  notarioId: string;

  /** Vehículo destino; null = dejar al notario sin ruta. */
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  vehiculoId: number | null;
}

export class CambiarVehiculoDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  vehiculoActual: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  vehiculoNuevo: number;
}

export class ConfirmarRuteoDto {
  /** Fecha y hora de salida del CDL (ISO 8601). */
  @IsOptional()
  @IsDateString()
  salida?: string;
}
