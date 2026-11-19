import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { Client } from 'minio';

/**
 * Almacenamiento de actas con dos drivers intercambiables:
 *   - `local` (por defecto): volumen del contenedor (/data/actas).
 *   - `minio`: objetos S3 en el bucket configurado.
 *
 * El driver se elige con STORAGE_DRIVER. Así el sistema funciona aunque
 * MinIO no esté disponible en la red, y se activa sin cambiar código.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly driver = (process.env.STORAGE_DRIVER || 'local').toLowerCase();
  private readonly baseDir = process.env.ACTAS_DIR || '/data/actas';
  private readonly bucket = process.env.MINIO_BUCKET || 'smre-actas';
  private client: Client | null = null;

  async onModuleInit(): Promise<void> {
    if (this.driver !== 'minio') {
      await fs.mkdir(this.baseDir, { recursive: true });
      this.logger.log(`Actas en almacenamiento local: ${this.baseDir}`);
      return;
    }

    this.client = new Client({
      endPoint: process.env.MINIO_ENDPOINT || 'minio',
      port: Number(process.env.MINIO_PORT || 9000),
      useSSL: process.env.MINIO_USE_SSL === 'true',
      accessKey:
        process.env.MINIO_ACCESS_KEY ||
        process.env.MINIO_ROOT_USER ||
        'minioadmin',
      secretKey:
        process.env.MINIO_SECRET_KEY ||
        process.env.MINIO_ROOT_PASSWORD ||
        'minioadmin2026',
    });

    try {
      const existe = await this.client.bucketExists(this.bucket);
      if (!existe) await this.client.makeBucket(this.bucket);
      this.logger.log(
        `Actas en MinIO: ${process.env.MINIO_ENDPOINT || 'minio'}:${
          process.env.MINIO_PORT || 9000
        }/${this.bucket}`,
      );
    } catch (e: any) {
      this.logger.error(
        `No se pudo inicializar MinIO (${e?.message}). Se usará disco local.`,
      );
      this.client = null;
    }
  }

  get driverActual(): string {
    return this.client ? 'minio' : 'local';
  }

  private claveSegura(key: string): string {
    return key
      .replace(/\\/g, '/')
      .replace(/\.\./g, '')
      .replace(/^\/+/, '');
  }

  async guardar(key: string, buffer: Buffer, mime: string): Promise<string> {
    const k = this.claveSegura(key);
    if (this.client) {
      await this.client.putObject(this.bucket, k, buffer, buffer.length, {
        'Content-Type': mime,
      });
      return k;
    }

    const full = path.join(this.baseDir, k);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, buffer);
    return k;
  }

  async leer(key: string): Promise<Buffer | null> {
    const k = this.claveSegura(key);
    if (this.client) {
      try {
        const stream = await this.client.getObject(this.bucket, k);
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
          chunks.push(Buffer.from(chunk as Buffer));
        }
        return Buffer.concat(chunks);
      } catch {
        return null;
      }
    }

    try {
      return await fs.readFile(path.join(this.baseDir, k));
    } catch {
      return null;
    }
  }
}
