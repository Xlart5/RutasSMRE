import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export const ESTADOS_NOTARIO = [
  'registrado',
  'app_vinculada',
  'asignado',
  'activo',
  'finalizado',
  'baja',
] as const;

/** Límites aproximados del departamento de Cochabamba (con margen). */
export const LIMITES_COCHABAMBA = {
  latMin: -18.6,
  latMax: -16.0,
  lonMin: -67.6,
  lonMax: -63.9,
};

const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const vacioANulo = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const v = value.trim();
  return v === '' ? null : v;
};

/** Campos comunes del notario; todos opcionales. */
class DatosNotarioDto {
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @Length(0, 80)
  apellidos?: string;

  @IsOptional()
  @Transform(vacioANulo)
  @Matches(/^[0-9+\-\s]{6,20}$/, { message: 'teléfono inválido' })
  telefono?: string | null;

  @IsOptional()
  @Transform(vacioANulo)
  @IsEmail({}, { message: 'correo inválido' })
  correo?: string | null;

  @IsOptional()
  @Transform(vacioANulo)
  @IsString()
  @Length(0, 200)
  domicilioDireccion?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'latitud inválida' })
  @Min(LIMITES_COCHABAMBA.latMin, { message: 'la latitud está fuera de Cochabamba' })
  @Max(LIMITES_COCHABAMBA.latMax, { message: 'la latitud está fuera de Cochabamba' })
  domicilioLat?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'longitud inválida' })
  @Min(LIMITES_COCHABAMBA.lonMin, { message: 'la longitud está fuera de Cochabamba' })
  @Max(LIMITES_COCHABAMBA.lonMax, { message: 'la longitud está fuera de Cochabamba' })
  domicilioLon?: number | null;

  @IsOptional()
  @Transform(vacioANulo)
  @IsString()
  @Length(2, 80)
  provincia?: string | null;

  @IsOptional()
  @Transform(vacioANulo)
  @IsString()
  @Length(2, 80)
  municipio?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  circunscripcion?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  recintoId?: number | null;

  @IsOptional()
  @IsIn(ESTADOS_NOTARIO as unknown as string[])
  estado?: (typeof ESTADOS_NOTARIO)[number];

  @IsOptional()
  @Transform(vacioANulo)
  @IsString()
  @Length(0, 500)
  observaciones?: string | null;
}

export class CrearNotarioDto extends DatosNotarioDto {
  @Transform(recortar)
  @Matches(/^[0-9A-Za-z\-]{4,20}$/, { message: 'CI inválido (4 a 20 caracteres, sin espacios)' })
  ci: string;

  @Transform(recortar)
  @IsString()
  @Length(2, 80)
  nombres: string;
}

export class ActualizarNotarioDto extends DatosNotarioDto {
  @IsOptional()
  @Transform(recortar)
  @Matches(/^[0-9A-Za-z\-]{4,20}$/, { message: 'CI inválido (4 a 20 caracteres, sin espacios)' })
  ci?: string;

  @IsOptional()
  @Transform(recortar)
  @IsString()
  @Length(2, 80)
  nombres?: string;
}

/**
 * Importación masiva. Cada fila se valida por separado (con CrearNotarioDto)
 * para devolver un reporte de errores por fila en vez de rechazar el lote.
 * El panel envía lotes de hasta 300 filas.
 */
export class ImportarNotariosDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(300)
  @IsObject({ each: true })
  filas: Record<string, unknown>[];

  /** Número de la primera fila del lote en el archivo (para el reporte). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  filaInicial?: number;
}

/** Emisión masiva de códigos de activación. */
export class EmitirCodigosDto {
  /** true (por defecto): no reemplaza los códigos ya emitidos y entregados. */
  @IsOptional()
  @IsBoolean()
  soloSinCodigo?: boolean;
}
