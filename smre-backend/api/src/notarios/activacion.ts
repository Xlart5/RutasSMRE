import { createHmac, randomInt, timingSafeEqual } from 'crypto';

/** Sin 0/O, 1/I/L ni U: se dicta por teléfono y se copia a mano sin dudas. */
const ALFABETO = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const LARGO = 8;

/** Intentos fallidos permitidos con un mismo código antes de bloquearlo. */
export const MAX_INTENTOS_ACTIVACION = 10;

/** Código nuevo con el formato XXXX-XXXX (30^8 ≈ 6,5·10^11 combinaciones). */
export function generarCodigoActivacion(): string {
  let c = '';
  for (let i = 0; i < LARGO; i++) c += ALFABETO[randomInt(ALFABETO.length)];
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

/** Quita guiones y espacios y pasa a mayúsculas: "abcd-efgh" = "ABCDEFGH". */
export function normalizarCodigo(codigo: string): string {
  return String(codigo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** HMAC del código ligado al CI: un hash filtrado no sirve para otro notario. */
export function hashCodigo(ci: string, codigo: string, secreto: string): string {
  return createHmac('sha256', secreto)
    .update(`activacion:${String(ci).trim().toUpperCase()}:${normalizarCodigo(codigo)}`)
    .digest('hex');
}

export function codigoCoincide(ci: string, codigo: string, hash: string | null, secreto: string): boolean {
  if (!hash || normalizarCodigo(codigo).length !== LARGO) return false;
  const a = Buffer.from(hashCodigo(ci, codigo, secreto));
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}
