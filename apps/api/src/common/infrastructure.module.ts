import {
  Global,
  Inject,
  Module,
  type OnModuleDestroy,
} from '@nestjs/common';
import Redis from 'ioredis';
import type { Pool } from 'pg';
import { createDatabase, type Database } from '@aiem/database';
import type { AuthInstance } from '@aiem/auth';
import { loadApiEnv, type ApiEnv } from './config';

export const API_ENV = Symbol('API_ENV');
export const PG_POOL = Symbol('PG_POOL');
export const DRIZZLE_DB = Symbol('DRIZZLE_DB');
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');
export const BETTER_AUTH = Symbol('BETTER_AUTH');

@Global()
@Module({
  providers: [
    {
      provide: API_ENV,
      useFactory: (): ApiEnv => loadApiEnv(),
    },
    {
      provide: 'DB_BUNDLE',
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => createDatabase(env.DATABASE_URL),
    },
    {
      provide: PG_POOL,
      inject: ['DB_BUNDLE'],
      useFactory: (bundle: { pool: Pool }) => bundle.pool,
    },
    {
      provide: DRIZZLE_DB,
      inject: ['DB_BUNDLE'],
      useFactory: (bundle: { db: Database }) => bundle.db,
    },
    {
      provide: REDIS_CLIENT,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) =>
        new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3 }),
    },
    {
      provide: BETTER_AUTH,
      inject: [DRIZZLE_DB, API_ENV],
      useFactory: async (db: Database, env: ApiEnv): Promise<AuthInstance> => {
        const { createAuth } = await import('@aiem/auth');
        return createAuth({
          db,
          secret: env.BETTER_AUTH_SECRET,
          baseURL: env.BETTER_AUTH_URL,
          trustedOrigins: [env.WEB_URL, env.BETTER_AUTH_URL],
          advanced: {
            crossSubDomainCookies: {
              enabled: true,
              domain: '.localhost',
            },
          },
        });
      },
    },
  ],
  exports: [API_ENV, PG_POOL, DRIZZLE_DB, REDIS_CLIENT, BETTER_AUTH],
})
export class InfrastructureModule implements OnModuleDestroy {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([this.pool.end(), this.redis.quit()]);
  }
}