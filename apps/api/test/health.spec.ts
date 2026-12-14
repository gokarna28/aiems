import { Test } from '@nestjs/testing';
import { HealthController } from '../src/modules/health/health.controller';
import { PG_POOL, REDIS_CLIENT } from '../src/common/infrastructure.module';

describe('HealthController', () => {
  it('returns ok for liveness and ready when Postgres + Redis respond', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: PG_POOL,
          useValue: { query: jest.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }) },
        },
        {
          provide: REDIS_CLIENT,
          useValue: { ping: jest.fn().mockResolvedValue('PONG') },
        },
      ],
    }).compile();

    const controller = moduleRef.get(HealthController);
    expect(controller.health()).toEqual({ status: 'ok', service: 'aiem-api' });
    await expect(controller.ready()).resolves.toEqual({
      status: 'ready',
      postgres: 'ok',
      redis: 'ok',
    });
  });
});
