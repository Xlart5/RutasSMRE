import { SinHtml } from '../../common/sin-html';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';

/**
 * Alerta reportada manualmente desde la app del chofer (SOS u observación).
 * El servidor la registra en la tabla `alertas` para que aparezca en el panel
 * del TED y en Grafana.
 */
export class CrearAlertaDto {
  @IsString()
  @Length(2, 40)
  tipo: string;

  @IsString()
  @Length(2, 300)
  @SinHtml()
  mensaje: string;

  @IsOptional()
  @IsIn(['baja', 'media', 'alta'])
  severidad?: string;

  @IsUUID()
  choferId: string;

  @IsOptional()
  @IsUUID()
  rutaId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitud?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitud?: number;
}
