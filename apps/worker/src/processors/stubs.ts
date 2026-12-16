import { QUEUE_NAMES } from '@aiem/types';
import { type Job } from 'bullmq';

export interface SyncJobPayload {
  organizationId: string;
  storeId: string;
  syncType: 'full' | 'incremental';
}

export interface AnalyticsJobPayload {
  organizationId: string;
  storeId: string;
  windowDays: number;
}

export interface NotificationJobPayload {
  organizationId: string;
  storeId?: string;
  channel: 'in_app' | 'email';
  title: string;
}

export interface WebhookJobPayload {
  eventRowId: string;
  organizationId: string;
  storeId: string;
  eventId: string;
  eventType: string;
}

export async function processSyncJob(job: Job<SyncJobPayload>) {
  return {
    queue: QUEUE_NAMES.SYNC,
    jobId: job.id,
    organizationId: job.data.organizationId,
    storeId: job.data.storeId,
    status: 'phase1_stub_acknowledged',
  };
}

export async function processAnalyticsJob(job: Job<AnalyticsJobPayload>) {
  return {
    queue: QUEUE_NAMES.ANALYTICS,
    jobId: job.id,
    organizationId: job.data.organizationId,
    storeId: job.data.storeId,
    status: 'phase1_stub_acknowledged',
  };
}

export async function processNotificationJob(
  job: Job<NotificationJobPayload>,
) {
  return {
    queue: QUEUE_NAMES.NOTIFICATIONS,
    jobId: job.id,
    organizationId: job.data.organizationId,
    channel: job.data.channel,
    status: 'phase1_stub_acknowledged',
  };
}

export async function processWebhookJob(job: Job<WebhookJobPayload>) {
  return {
    queue: QUEUE_NAMES.WEBHOOKS,
    jobId: job.id,
    organizationId: job.data.organizationId,
    storeId: job.data.storeId,
    eventId: job.data.eventId,
    status: 'phase1_stub_acknowledged',
  };
}
