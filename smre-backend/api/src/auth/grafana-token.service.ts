import { Injectable } from '@nestjs/common';
import { createHmac } from 'crypto';

export const EMISOR_GRAFANA = 'smre-grafana';
export const AUDIENCIA_GRAFANA = 'smre-grafana';
export const DURACION_GRAFANA_MS = 8 * 60 * 60 * 1000; // 8 horas

/**
 * Token de sesión para el proxy de Grafana.
 *
 * El panel ya autenticó al usuario contra Keycloak. Este token NO da acceso a
 * la API: solo lo verifica el proxy de Next.js para inyectar la identidad en
 * Grafana (`auth.proxy`). Así Grafana no tiene login propio ni pide una segunda
 * contraseña, y el usuario final sigue usando un único inicio de sesión.
 */
@Injectable()
export class GrafanaTokenService {
  private get secreto(): string {
    const valor = process.env.GRAFANA_PROXY_SECRET;
    if (!valor) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error(
          'GRAFANA_PROXY_SECRET es obligatorio en producción: el proxy de Grafana no puede firmar sesiones con un valor por defecto',
        );
      }
      return 'smre-grafana-proxy-2026-cambiar-en-produccion';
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

  private firmarPartes(cabecera: string, cuerpo: string): string {
    return this.codificar(
      createHmac('sha256', this.secreto)
        .update(`${cabecera}.${cuerpo}`)
        .digest(),
    );
  }

  emitir(claims: Record<string, unknown>): {
    token: string;
    expiraEn: number;
  } {
    const ahora = Date.now();
    const expiraEn = ahora + DURACION_GRAFANA_MS;
    const cabecera = this.codificar(
      JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
    );
    const cuerpo = this.codificar(
      JSON.stringify({
        ...claims,
        iss: EMISOR_GRAFANA,
        aud: AUDIENCIA_GRAFANA,
        tipo: 'grafana',
        iat: Math.floor(ahora / 1000),
        exp: Math.floor(expiraEn / 1000),
      }),
    );
    return {
      token: `${cabecera}.${cuerpo}.${this.firmarPartes(cabecera, cuerpo)}`,
      expiraEn,
    };
  }
}
