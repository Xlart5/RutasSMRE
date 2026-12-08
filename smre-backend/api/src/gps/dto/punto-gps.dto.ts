import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class PuntoGpsDto {
  /** UUID generado en el cliente para idempotencia offline */
  @IsUUID()
  eventId: string;

  @IsUUID()
  choferId: string;

  @IsOptional()
  @IsUUID()
  rutaId?: string;

  @IsOptional()
  @IsString()
  dispositivoId?: string;

  @IsNumber()
  @Min(-90)
  @Max(90)
  latitud: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitud: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  velocidadKmh?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  precisionMetros?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  bateriaPct?: number;

  @IsOptional()
  @IsBoolean()
  conectado?: boolean;

  @IsDateString()
  timestampEvento: string;

  /** El celular marcó la ubicación como simulada (app de GPS falso). */
  @IsOptional()
  @IsBoolean()
  simulado?: boolean;
}
