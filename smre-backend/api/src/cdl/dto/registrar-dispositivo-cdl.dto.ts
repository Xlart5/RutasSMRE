import { SinHtml } from '../../common/sin-html';
import { IsString, IsOptional, Length } from 'class-validator';

/** Vinculación única del celular de línea con la credencial del operador. */
export class RegistrarDispositivoCdlDto {
  @IsString()
  @Length(4, 40)
  codigoAcceso: string;

  @IsString()
  @Length(3, 200)
  dispositivoId: string;

  @IsString()
  @Length(16, 200)
  fingerprint: string;

  @IsOptional()
  @IsString()
  @Length(0, 120)
  @SinHtml()
  modelo?: string;
}
