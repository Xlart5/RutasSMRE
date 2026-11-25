import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';

/**
 * Alta del dispositivo del chofer. El IMEI es el identificador único: solo
 * puede registrarse una vez y queda ligado a la huella del teléfono.
 */
export class RegistrarDispositivoDto {
  @IsString()
  @Length(8, 40)
  imei: string;

  @IsOptional()
  @IsString()
  @Length(0, 40)
  imeiFuente?: string;

  @IsString()
  @Length(3, 120)
  nombre: string;

  @IsString()
  @Length(2, 80)
  cargo: string;

  @IsString()
  @Length(4, 30)
  carnet: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  circunscripcion: number;

  @IsString()
  @Length(2, 80)
  municipio: string;

  @IsString()
  @Length(2, 80)
  provincia: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  recinto?: string;

  @IsUUID()
  choferId: string;

  @IsString()
  @Length(8, 128)
  fingerprint: string;
}
