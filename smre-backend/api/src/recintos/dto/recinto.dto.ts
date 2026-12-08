import { SinHtml } from '../../common/sin-html';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Verificación enviada por el notario (multipart: los campos llegan como
 * texto). `checklist` es un JSON {clave: true|false} con las claves de
 * CHECKLIST_RECINTO.
 */
export class VerificarRecintoDto {
  @IsString()
  @Length(2, 2000)
  checklist: string;

  @Transform(({ value }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value))
  @IsBoolean({ message: 'cumple debe ser true o false' })
  cumple: boolean;

  @IsOptional()
  @Transform(recortar)
  @IsString()
  @Length(0, 1000)
  @SinHtml()
  observaciones?: string;

  @Type(() => Number)
  @IsNumber({}, { message: 'latitud inválida' })
  @Min(-90)
  @Max(90)
  latitud: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'longitud inválida' })
  @Min(-180)
  @Max(180)
  longitud: number;
}

export class DepurarRecintoDto {
  @Transform(recortar)
  @IsString()
  @Length(5, 500, { message: 'Explique el motivo (5 a 500 caracteres)' })
  @SinHtml()
  motivo: string;
}

export class HabilitarRecintoDto {
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @Length(0, 500)
  @SinHtml()
  observaciones?: string;
}

export class ReasignarRecintoDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  destinoId: number;
}

/** Cantidad de maletas (una por mesa de sufragio) que recibe el recinto. */
export class CambiarMesasRecintoDto {
  @Type(() => Number)
  @IsInt({ message: 'La cantidad de maletas debe ser un número entero' })
  @Min(0, { message: 'La cantidad de maletas no puede ser negativa' })
  @Max(200, { message: 'Un recinto no recibe más de 200 maletas' })
  numMesas: number;
}
