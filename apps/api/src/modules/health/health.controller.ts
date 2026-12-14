import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from 'pg';
import type Redis from 'ioredis';
import { PG_POOL, REDIS_CLIENT } from '../../common/infrastructure.module';

@Controller()
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'aiem-api' };
  }

  @Get('ready')
  async ready() {
    try {
      await this.pool.query('SELECT 1');
      const pong = await this.redis.ping();
      if (pong !== 'PONG') {
        throw new Error(`Unexpected Redis PING response: ${pong}`);
      }
      return { status: 'ready', postgres: 'ok', redis: 'ok' };
    } catch (error) {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        error: error instanceof Error ? error.message : 'Dependency check failed',
      });
    }
  }
}
