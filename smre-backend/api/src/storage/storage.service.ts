import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';

/**
 * Almacenamiento de actas en el volumen local del contenedor (/data/actas).
 *
 * Se eligió disco local porque es el único driver desplegado: el stack no
 * incluye un servicio MinIO/S3 y el volumen de Docker ya garantiza persistencia
 * entre reinicios. Tener un driver S3 "opcional" que nunca se usa obligaba a
 * cargar dependencias con CVEs conocidos, así que se retiró.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly baseDir = process.env.ACTAS_DIR || '/data/actas';

  async onModuleInit(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    this.logger.log(`Actas en almacenamiento local: ${this.baseDir}`);
  }

  get driverActual(): string {
    return 'local';
  }

  private claveSegura(key: string): string {
    return key
      .replace(/\\/g, '/')
      .replace(/\.\./g, '')
      .replace(/^\/+/, '');
  }

  async guardar(key: string, buffer: Buffer, _mime: string): Promise<string> {
    const k = this.claveSegura(key);
    const full = path.join(this.baseDir, k);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, buffer);
    return k;
  }

  async leer(key: string): Promise<Buffer | null> {
    const k = this.claveSegura(key);
    try {
      return await fs.readFile(path.join(this.baseDir, k));
    } catch {
      return null;
    }
  }
}
