import { IsString, Length } from 'class-validator';

/**
 * Recuperación de acceso: el mismo teléfono (misma huella) puede volver a
 * obtener su token sin crear un registro nuevo.
 */
export class AccesoDispositivoDto {
  @IsString()
  @Length(8, 40)
  imei: string;

  @IsString()
  @Length(8, 128)
  fingerprint: string;
}
