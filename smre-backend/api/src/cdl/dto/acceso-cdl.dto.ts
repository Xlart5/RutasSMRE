import { IsString, Length } from 'class-validator';

export class AccesoCdlDto {
  @IsString()
  @Length(3, 200)
  dispositivoId: string;

  @IsString()
  @Length(16, 200)
  fingerprint: string;
}
