import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { QUEUE_NAMES } from '@aiem/types';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import {
  processAnalyticsJob,
  processNotificationJob,
  processSyncJob,
  processWebhookJob,
} from './processors/stubs';

@Injectable()
export class WorkerRuntimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerRuntimeService.name);
  private connection: Redis | null = null;
  private workers: Worker[] = [];
  private queues: Queue[] = [];

  async onModuleInit(): Promise<void> {
    const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
    this.connection = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
    });

    const defaultJobOptions = {
      attempts: 3,
      backoff: { type: 'exponential' as const, delay: 1000 },
      removeOnComplete: 100,
      removeOnFail: 500,
    };

    this.queues = [
      new Queue(QUEUE_NAMES.SYNC, { connection: this.connection, defaultJobOptions }),
      new Queue(QUEUE_NAMES.ANALYTICS, { connection: this.connection, defaultJobOptions }),
      new Queue(QUEUE_NAMES.NOTIFICATIONS, { connection: this.connection, defaultJobOptions }),
      new Queue(QUEUE_NAMES.WEBHOOKS, { connection: this.connection, defaultJobOptions }),
    ];

    this.workers = [
      new Worker(QUEUE_NAMES.SYNC, processSyncJob, { connection: this.connection }),
      new Worker(QUEUE_NAMES.ANALYTICS, processAnalyticsJob, { connection: this.connection }),
      new Worker(QUEUE_NAMES.NOTIFICATIONS, processNotificationJob, { connection: this.connection }),
      new Worker(QUEUE_NAMES.WEBHOOKS, processWebhookJob, { connection: this.connection }),
    ];

    this.logger.log(
      `BullMQ workers initialized for queues: ${Object.values(QUEUE_NAMES).join(', ')}`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([
      ...this.workers.map((w) => w.close()),
      ...this.queues.map((q) => q.close()),
    ]);
    if (this.connection) {
      await this.connection.quit();
    }
  }
}
