import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export const TIPOS_VEHICULO = ['auto', 'vagoneta', 'camioneta', 'minibus', 'micro', 'bus'] as const;
export const ESTADOS_VEHICULO = ['disponible', 'asignado', 'en_ruta', 'finalizado', 'fuera_de_servicio'] as const;

/** Placa boliviana: 3 o 4 dígitos y 3 letras (se quitan espacios y guiones). */
export const normalizarPlaca = (v: unknown) =>
  typeof v === 'string' ? v.toUpperCase().replace(/[\s-]/g, '') : v;
export const PLACA = /^\d{3,4}[A-Z]{3}$/;

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const vacioANulo = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const v = value.trim();
  return v === '' ? null : v;
};

class MedidasDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(80)
  asientos?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(50000)
  volumenCargaL?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(30000)
  cargaMaxKg?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(2000)
  cargaLargoCm?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(500)
  cargaAnchoCm?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(500)
  cargaAltoCm?: number;
}

export class GuardarModeloDto extends MedidasDto {
  @IsOptional() @Transform(recortar) @IsString() @Length(2, 40)
  marca?: string;

  @IsOptional() @Transform(recortar) @IsString() @Length(1, 60)
  modelo?: string;

  @IsOptional() @IsIn(TIPOS_VEHICULO as unknown as string[])
  tipo?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1950) @Max(2100)
  anioDesde?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1950) @Max(2100)
  anioHasta?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1000) @Max(20000)
  largoMm?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1000) @Max(3000)
  anchoMm?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1000) @Max(5000)
  altoMm?: number;

  @IsOptional() @IsBoolean()
  verificado?: boolean;

  @IsOptional() @Transform(vacioANulo) @IsString() @Length(0, 200)
  fuente?: string | null;
}

export class GuardarVehiculoDto extends MedidasDto {
  @IsOptional()
  @Transform(({ value }) => normalizarPlaca(value))
  @Matches(PLACA, { message: 'placa inválida (formato boliviano: 1234ABC)' })
  placa?: string;

  /** Modelo del catálogo: rellena tipo, marca, modelo y medidas que no se envíen. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  modeloId?: number | null;

  @IsOptional() @IsIn(TIPOS_VEHICULO as unknown as string[])
  tipo?: string;

  @IsOptional() @Transform(recortar) @IsString() @Length(2, 40)
  marca?: string;

  @IsOptional() @Transform(recortar) @IsString() @Length(1, 60)
  modelo?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1950) @Max(2100)
  anio?: number | null;

  @IsOptional() @Transform(vacioANulo) @IsString() @Length(0, 30)
  color?: string | null;

  @IsOptional() @Transform(vacioANulo) @IsString() @Length(0, 120)
  propietario?: string | null;

  @IsOptional() @Transform(vacioANulo) @IsString() @Length(0, 120)
  choferNombre?: string | null;

  @IsOptional() @Transform(vacioANulo) @Matches(/^[0-9A-Za-z-]{4,20}$/, { message: 'CI del chofer inválido' })
  choferCi?: string | null;

  @IsOptional() @Transform(vacioANulo) @Matches(/^[0-9+\-\s]{6,20}$/, { message: 'teléfono del chofer inválido' })
  choferTelefono?: string | null;

  @IsOptional() @Transform(vacioANulo) @IsString() @Length(0, 30)
  choferLicencia?: string | null;

  /** Corrección manual de cuántas maletas entran (null = estimar). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(500)
  capacidadMaletas?: number | null;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  cdlId?: number | null;

  @IsOptional() @IsIn(ESTADOS_VEHICULO as unknown as string[])
  estado?: string;

  @IsOptional() @Transform(vacioANulo) @IsString() @Length(0, 500)
  observaciones?: string | null;
}

/** Importación masiva: filas con texto libre, se validan una por una. */
export class ImportarVehiculosDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsObject({ each: true })
  filas: Record<string, unknown>[];

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  filaInicial?: number;
}
