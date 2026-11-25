import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Cuerpo para planificar una ruta que visite varios recintos en orden óptimo. */
export class PlanificarRutaDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nombre?: string;

  @IsOptional()
  @IsUUID('4')
  choferId?: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(25)
  @IsInt({ each: true })
  recintoIds: number[];

  /** Si es false, respeta el orden recibido en `recintoIds`. */
  @IsOptional()
  @IsBoolean()
  optimizar?: boolean;

  /** Punto de partida; si se omite se usa el último GPS del chofer. */
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  origenLat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  origenLon?: number;

  /** Velocidad media usada para estimar tiempos cuando no hay OSRM. */
  @IsOptional()
  @IsNumber()
  @Min(5)
  @Max(120)
  velocidadPromedioKmh?: number;
}
