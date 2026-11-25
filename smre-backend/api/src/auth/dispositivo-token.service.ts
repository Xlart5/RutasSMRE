import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

export const EMISOR_DISPOSITIVO = 'smre-dispositivo';
export const DURACION_TOKEN_MS = 30 * 24 * 60 * 60 * 1000; // 30 días

/**
 * Tokens de dispositivo (app móvil del chofer).
 *
 * La app no usa Keycloak: se identifica con su IMEI. El backend emite un JWT
 * HS256 firmado con DEVICE_JWT_SECRET, ligado al IMEI y a la huella del
 * teléfono. El guard global acepta tanto tokens de Keycloak (panel web) como
 * tokens de dispositivo (app móvil).
 */
@Injectable()
export class DispositivoTokenService {
  private get secreto(): string {
    const valor = process.env.DEVICE_JWT_SECRET;
    if (!valor) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error(
          'DEVICE_JWT_SECRET es obligatorio en producción: los tokens de dispositivo no pueden firmarse con el valor por defecto',
        );
      }
      return 'smre-dispositivo-2026-cambiar-en-produccion';
    }
    return valor;
  }

  private codificar(valor: Buffer | string): string {
    return Buffer.from(valor)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }

  private decodificar(parte: string): Buffer {
    const pad = parte.length % 4 === 0 ? '' : '='.repeat(4 - (parte.length % 4));
    return Buffer.from(
      parte.replace(/-/g, '+').replace(/_/g, '/') + pad,
      'base64',
    );
  }

  private firmarPartes(cabecera: string, cuerpo: string): string {
    return this.codificar(
      createHmac('sha256', this.secreto)
        .update(`${cabecera}.${cuerpo}`)
        .digest(),
    );
  }

  /** Verifica si el token fue emitido por este servicio (sin validar firma). */
  esTokenDispositivo(token: string): boolean {
    try {
      const partes = token.split('.');
      if (partes.length !== 3) return false;
      const payload = JSON.parse(this.decodificar(partes[1]).toString('utf8'));
      return payload?.iss === EMISOR_DISPOSITIVO;
    } catch {
      return false;
    }
  }

  emitir(claims: Record<string, unknown>): {
    token: string;
    expiraEn: number;
  } {
    const ahora = Date.now();
    const expiraEn = ahora + DURACION_TOKEN_MS;
    const cabecera = this.codificar(
      JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
    );
    const cuerpo = this.codificar(
      JSON.stringify({
        ...claims,
        iss: EMISOR_DISPOSITIVO,
        aud: 'smre-api',
        tipo: 'dispositivo',
        iat: Math.floor(ahora / 1000),
        exp: Math.floor(expiraEn / 1000),
      }),
    );
    return {
      token: `${cabecera}.${cuerpo}.${this.firmarPartes(cabecera, cuerpo)}`,
      expiraEn,
    };
  }

  verificar(token: string): any {
    const partes = token.split('.');
    if (partes.length !== 3) {
      throw new UnauthorizedException('Token de dispositivo mal formado');
    }

    const esperada = Buffer.from(this.firmarPartes(partes[0], partes[1]));
    const recibida = Buffer.from(partes[2]);
    if (
      esperada.length !== recibida.length ||
      !timingSafeEqual(esperada, recibida)
    ) {
      throw new UnauthorizedException('Firma del token de dispositivo no válida');
    }

    let payload: any;
    try {
      payload = JSON.parse(this.decodificar(partes[1]).toString('utf8'));
    } catch {
      throw new UnauthorizedException('Token de dispositivo ilegible');
    }

    if (payload.iss !== EMISOR_DISPOSITIVO) {
      throw new UnauthorizedException('Emisor de token no válido');
    }
    if (!payload.exp || payload.exp * 1000 <= Date.now()) {
      throw new UnauthorizedException('Token de dispositivo expirado');
    }
    return payload;
  }
}
