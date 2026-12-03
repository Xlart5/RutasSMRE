import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { origenPermitido } from './common/cors';

async function bootstrap() {
  // Fail-closed: en producción no se permite arrancar con la autenticación
  // desactivada. Un despliegue mal configurado no debe quedar abierto.
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.AUTH_ENABLED !== 'true'
  ) {
    throw new Error(
      'AUTH_ENABLED debe ser "true" en producción. El arranque se aborta para evitar un API sin autenticación.',
    );
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { cors: false });
  // Un lote GPS puede traer hasta 1 000 puntos (~250 KB) cuando un celular
  // se pone al día tras estar sin señal; el límite por defecto (100 KB) lo
  // rechazaba con un error 500.
  app.useBodyParser('json', { limit: '1mb' });

  app.getHttpAdapter().getInstance().disable('x-powered-by');

  // Cabeceras de seguridad básicas (el panel y las apps no necesitan más).
  app.use((_req: any, res: any, next: () => void) => {
    // Cloudflare termina TLS; el navegador solo debe volver por HTTPS.
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Permissions-Policy',
      'geolocation=(), camera=(), microphone=()',
    );
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    next();
  });

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, permitido?: boolean) => void,
    ) => {
      if (origenPermitido(origin)) return callback(null, true);
      // Sin cabeceras CORS: el navegador bloquea la lectura, sin error 500.
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86_400,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.listen(process.env.PORT ?? 3000);
  console.log(`SMRE API listening on port ${process.env.PORT ?? 3000}`);
}
bootstrap();
