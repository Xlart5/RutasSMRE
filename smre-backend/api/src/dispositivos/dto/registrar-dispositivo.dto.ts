import { SinHtml } from '../../common/sin-html';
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
  @SinHtml()
  imeiFuente?: string;

  @IsString()
  @Length(3, 120)
  @SinHtml()
  nombre: string;

  @IsString()
  @Length(2, 80)
  @SinHtml()
  cargo: string;

  @IsString()
  @Length(4, 30)
  @SinHtml()
  carnet: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  circunscripcion: number;

  @IsString()
  @Length(2, 80)
  @SinHtml()
  municipio: string;

  @IsString()
  @Length(2, 80)
  @SinHtml()
  provincia: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  @SinHtml()
  recinto?: string;

  @IsUUID()
  choferId: string;

  /**
   * Código de activación de un solo uso que entrega el TED (XXXX-XXXX).
   * Obligatorio para vincular un celular nuevo; no hace falta si el mismo
   * celular ya estaba vinculado a este CI (reinstalación).
   */
  @IsOptional()
  @Matches(/^[A-Za-z0-9 -]{4,20}$/, { message: 'código de activación inválido' })
  codigoActivacion?: string;

  @IsString()
  @Length(8, 128)
  fingerprint: string;

  // ---- Datos del notario electoral (opcionales: versiones previas de la app
  // no los envían). Se usan para crear o vincular el registro en `notarios`.

  @IsOptional()
  @IsString()
  @Length(2, 80)
  @SinHtml()
  nombres?: string;

  @IsOptional()
  @IsString()
  @Length(0, 80)
  @SinHtml()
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
  @SinHtml()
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
