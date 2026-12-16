import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { QUEUE_NAMES } from '@aiem/types';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import type { ApiEnv } from '../../common/config';
import { API_ENV } from '../../common/infrastructure.module';

export interface WebhookJobPayload {
  eventRowId: string;
  organizationId: string;
  storeId: string;
  eventId: string;
  eventType: string;
}

@Injectable()
export class WebhookQueueService implements OnModuleDestroy {
  private readonly connection: Redis;
  private readonly queue: Queue<WebhookJobPayload>;

  constructor(@Inject(API_ENV) env: ApiEnv) {
    this.connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    this.queue = new Queue<WebhookJobPayload>(QUEUE_NAMES.WEBHOOKS, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });
  }

  async enqueue(payload: WebhookJobPayload): Promise<void> {
    const safeId = `${payload.storeId}_${payload.eventId}`.replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    await this.queue.add('webhook.event', payload, {
      jobId: `webhook_${safeId}`,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    await this.connection.quit();
  }
}
