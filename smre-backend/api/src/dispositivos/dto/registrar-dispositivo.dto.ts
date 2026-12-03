import { Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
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

  // ---- Datos del notario electoral (opcionales: versiones previas de la app
  // no los envían). Se usan para crear o vincular el registro en `notarios`.

  @IsOptional()
  @IsString()
  @Length(2, 80)
  nombres?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  apellidos?: string;

  @IsOptional()
  @Matches(/^[0-9+\-\s]{6,20}$/, { message: 'teléfono inválido' })
  telefono?: string;

  @IsOptional()
  @IsEmail({}, { message: 'correo inválido' })
  correo?: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  domicilioDireccion?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-18.6)
  @Max(-16.0)
  domicilioLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-67.6)
  @Max(-63.9)
  domicilioLon?: number;
}
