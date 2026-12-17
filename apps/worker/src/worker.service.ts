import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { createDatabase, type Database } from '@aiem/database';
import { WooCommerceClient } from '@aiem/integration-sdk';
import { COMMERCE_SYNC_RECONCILE_INTERVAL_MS, QUEUE_NAMES } from '@aiem/types';
import { Queue, Worker, type Job } from 'bullmq';
import Redis from 'ioredis';
import {
  processAnalyticsJob,
  processNotificationJob,
} from './processors/stubs';
import {
  processSyncJob,
  type SyncJobPayload,
  type SyncProcessorDeps,
} from './processors/commerce-sync.processor';
import {
  processWebhookJob,
  type WebhookJobPayload,
  type WebhookProcessorDeps,
} from './processors/webhook.processor';
import {
  runReconciliationTick,
} from './processors/reconcile.scheduler';

@Injectable()
export class WorkerRuntimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerRuntimeService.name);
  private connection: Redis | null = null;
  private workers: Worker[] = [];
  private queues: Queue[] = [];
  private syncQueue: Queue<SyncJobPayload> | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private dbBundle: ReturnType<typeof createDatabase> | null = null;

  async onModuleInit(): Promise<void> {
    const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
    const databaseUrl =
      process.env.DATABASE_URL ??
      'postgresql://aiem:aiem_dev_password@localhost:5432/aiem';
    const encryptionKey = process.env.CREDENTIALS_ENCRYPTION_KEY ?? '';
    const allowInsecureLocalhost = process.env.NODE_ENV !== 'production';

    this.connection = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
    });
    this.dbBundle = createDatabase(databaseUrl);

    const createClient = (options: {
      baseUrl: string;
      consumerKey: string;
      consumerSecret: string;
    }) =>
      new WooCommerceClient({
        baseUrl: options.baseUrl,
        consumerKey: options.consumerKey,
        consumerSecret: options.consumerSecret,
      });

    const onEvent = (event: Record<string, unknown>) => {
      this.logger.log(JSON.stringify(event));
    };

    const syncDeps: SyncProcessorDeps = {
      db: this.dbBundle.db,
      encryptionKey,
      createClient,
      allowInsecureLocalhost,
      onEvent,
    };
    const webhookDeps: WebhookProcessorDeps = {
      db: this.dbBundle.db,
      encryptionKey,
      createClient,
      allowInsecureLocalhost,
      onEvent,
    };

    const defaultJobOptions = {
      attempts: 3,
      backoff: { type: 'exponential' as const, delay: 1000 },
      removeOnComplete: 100,
      removeOnFail: 500,
    };

    this.syncQueue = new Queue<SyncJobPayload>(QUEUE_NAMES.SYNC, {
      connection: this.connection,
      defaultJobOptions,
    });
    this.queues = [
      this.syncQueue,
      new Queue(QUEUE_NAMES.ANALYTICS, {
        connection: this.connection,
        defaultJobOptions,
      }),
      new Queue(QUEUE_NAMES.NOTIFICATIONS, {
        connection: this.connection,
        defaultJobOptions,
      }),
      new Queue(QUEUE_NAMES.WEBHOOKS, {
        connection: this.connection,
        defaultJobOptions,
      }),
    ];

    this.workers = [
      new Worker(
        QUEUE_NAMES.SYNC,
        (job: Job<SyncJobPayload>) => processSyncJob(job, syncDeps),
        { connection: this.connection },
      ),
      new Worker(
        QUEUE_NAMES.ANALYTICS,
        processAnalyticsJob as (job: Job) => Promise<unknown>,
        { connection: this.connection },
      ),
      new Worker(
        QUEUE_NAMES.NOTIFICATIONS,
        processNotificationJob as (job: Job) => Promise<unknown>,
        { connection: this.connection },
      ),
      new Worker(
        QUEUE_NAMES.WEBHOOKS,
        (job: Job<WebhookJobPayload>) => processWebhookJob(job, webhookDeps),
        { connection: this.connection },
      ),
    ];

    this.logger.log(
      `BullMQ workers initialized for queues: ${Object.values(QUEUE_NAMES).join(', ')}`,
    );

    const runTick = () => {
      const dbBundle = this.dbBundle;
      const syncQueue = this.syncQueue;
      if (!dbBundle || !syncQueue) return;
      void runReconciliationTick({
        db: dbBundle.db,
        enqueue: (payload, options) =>
          syncQueue.add('commerce.sync', payload, {
            ...defaultJobOptions,
            jobId: options.jobId,
          }),
        reconcileIntervalMs: COMMERCE_SYNC_RECONCILE_INTERVAL_MS,
        onEvent,
      })
        .then((result) => {
          if (
            result.eligibleStores > 0 ||
            result.staleRunsFailed > 0 ||
            result.enqueueFailed > 0
          ) {
            this.logger.log(
              JSON.stringify({ event: 'sync.reconcile.tick', ...result }),
            );
          }
        })
        .catch((error: unknown) => {
          this.logger.error(
            `Sync reconciliation tick failed (${error instanceof Error ? error.name : 'unknown'})`,
          );
        });
    };
    runTick();
    this.reconcileTimer = setInterval(runTick, 60_000);
    this.reconcileTimer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    await Promise.allSettled([
      ...this.workers.map((w) => w.close()),
      ...this.queues.map((q) => q.close()),
    ]);
    if (this.connection) {
      await this.connection.quit();
    }
    if (this.dbBundle) {
      await this.dbBundle.pool.end();
    }
  }
}
