import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * Registra intentos rechazados (401/403/429) para poder auditar fuerza bruta,
 * escaneo de endpoints y abuso de cuotas. No registra cuerpos ni tokens.
 */
@Catch()
export class SecurityLogFilter implements ExceptionFilter {
  private readonly log = new Logger('Seguridad');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    if (status === 401 || status === 403 || status === 429) {
      const usuario = (req as any)?.user;
      const identidad =
        usuario?.preferred_username || usuario?.sub || 'anonimo';
      const ip =
        String(req.headers?.['cf-connecting-ip'] || '').trim() ||
        String(req.headers?.['x-real-ip'] || '').trim() ||
        req.socket?.remoteAddress ||
        'desconocida';
      const ruta = req.originalUrl || req.url;
      this.log.warn(
        `${status} ${req.method} ${ruta} ip=${ip} usuario=${identidad}`,
      );
    }

    // Un error no previsto se responde genérico, pero su causa queda en el registro.
    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      const e = exception as any;
      this.log.error(`500 ${req.method} ${req.originalUrl || req.url}: ${e?.message ?? e}`, e?.stack);
    }

    if (res.headersSent) return;

    const respuesta =
      exception instanceof HttpException
        ? exception.getResponse()
        : { statusCode: status, message: 'Error interno del servidor' };

    res
      .status(status)
      .json(
        typeof respuesta === 'string'
          ? { statusCode: status, message: respuesta }
          : respuesta,
      );
  }
}
