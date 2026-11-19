import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createPublicKey, createVerify } from 'crypto';

type Jwk = {
  kid?: string;
  kty: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
};

/**
 * Verifica tokens JWT emitidos por Keycloak usando su JWKS público.
 * No requiere dependencias externas: usa crypto y fetch nativos de Node 20.
 */
@Injectable()
export class KeycloakTokenService {
  private jwksCache: { keys: Jwk[] } | null = null;
  private jwksAt = 0;

  private get baseUrl(): string {
    return process.env.KEYCLOAK_URL || 'http://keycloak:8080';
  }

  private get realm(): string {
    return process.env.KEYCLOAK_REALM || 'smre';
  }

  private get issuer(): string {
    return (
      process.env.AUTH_ISSUER || `http://localhost:8080/realms/${this.realm}`
    );
  }

  private decodePart(part: string): Buffer {
    const pad = part.length % 4 === 0 ? '' : '='.repeat(4 - (part.length % 4));
    return Buffer.from(
      part.replace(/-/g, '+').replace(/_/g, '/') + pad,
      'base64',
    );
  }

  private async obtenerJwks(force = false): Promise<{ keys: Jwk[] }> {
    const vigente =
      this.jwksCache && Date.now() - this.jwksAt < 10 * 60 * 1000;
    if (!force && vigente) return this.jwksCache as { keys: Jwk[] };

    const fetchFn = (globalThis as any).fetch;
    const url = `${this.baseUrl}/realms/${this.realm}/protocol/openid-connect/certs`;
    const resp = await fetchFn(url);
    if (!resp.ok) {
      throw new UnauthorizedException(
        'No se pudo obtener el JWKS de Keycloak',
      );
    }
    this.jwksCache = (await resp.json()) as { keys: Jwk[] };
    this.jwksAt = Date.now();
    return this.jwksCache;
  }

  async verificar(token: string): Promise<any> {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new UnauthorizedException('Token mal formado');
    }

    const header = JSON.parse(this.decodePart(parts[0]).toString('utf8'));
    const payload = JSON.parse(this.decodePart(parts[1]).toString('utf8'));

    if (payload.exp && payload.exp * 1000 <= Date.now()) {
      throw new UnauthorizedException('Token expirado');
    }
    if (payload.iss !== this.issuer) {
      throw new UnauthorizedException('Emisor de token no válido');
    }

    let jwks = await this.obtenerJwks();
    let jwk = jwks.keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      // Posible rotación de claves: se refresca el JWKS una vez
      jwks = await this.obtenerJwks(true);
      jwk = jwks.keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) {
      throw new UnauthorizedException('Clave de firma no encontrada');
    }

    const key = createPublicKey({ key: jwk as any, format: 'jwk' });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    if (!verifier.verify(key, this.decodePart(parts[2]))) {
      throw new UnauthorizedException('Firma del token no válida');
    }

    const aud = Array.isArray(payload.aud)
      ? payload.aud
      : [payload.aud].filter(Boolean);
    const audienciaEsperada = process.env.AUTH_AUDIENCE || 'smre-api';
    if (audienciaEsperada && !aud.includes(audienciaEsperada)) {
      throw new UnauthorizedException('Audiencia del token no válida');
    }

    return payload;
  }
}
