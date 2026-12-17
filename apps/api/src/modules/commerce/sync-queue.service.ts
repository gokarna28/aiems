import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { QUEUE_NAMES, type SyncType } from '@aiem/types';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import type { ApiEnv } from '../../common/config';
import { API_ENV } from '../../common/infrastructure.module';

export interface SyncJobPayload {
  organizationId: string;
  storeId: string;
  syncType: SyncType;
}

@Injectable()
export class SyncQueueService implements OnModuleDestroy {
  private readonly connection: Redis;
  private readonly queue: Queue<SyncJobPayload>;

  constructor(@Inject(API_ENV) env: ApiEnv) {
    this.connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    this.queue = new Queue<SyncJobPayload>(QUEUE_NAMES.SYNC, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });
  }

  async enqueue(
    payload: SyncJobPayload,
    options: { jobId?: string } = {},
  ): Promise<string> {
    const safeStoreId = payload.storeId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const jobId =
      options.jobId ??
      `sync_${safeStoreId}_${payload.syncType}_${Date.now()}_${randomUUID().slice(0, 8)}`;
    const job = await this.queue.add('commerce.sync', payload, { jobId });
    return String(job.id ?? jobId);
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    await this.connection.quit();
  }
}
