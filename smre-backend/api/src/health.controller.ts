import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from './auth/public.decorator';
import { DatabaseService } from './database/database.service';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Public()
  @Get()
  async check() {
    try {
      await this.db.pool.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        service: 'smre-api',
        database: 'no disponible',
      });
    }
    return {
      status: 'ok',
      service: 'smre-api',
      database: 'ok',
      timestamp: new Date().toISOString(),
    };
  }
}
