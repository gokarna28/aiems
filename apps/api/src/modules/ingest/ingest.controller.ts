import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { decryptSecret } from '@aiem/auth/credentials';
import {
  and,
  eq,
  isNull,
  sql,
  storeConnections,
  storeCredentials,
  stores,
  type Database,
  webhookEvents,
} from '@aiem/database';
import {
  verifyWebhookSignature,
  verifyWooCommerceWebhookSignature,
} from '@aiem/integration-sdk';
import { webhookEnvelopeSchema } from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB } from '../../common/infrastructure.module';
import { type AuthenticatedRequest, parseWithZod } from '../../common/request.utils';
import { RequireStoreScopes, StoreApiKeyGuard } from '../../common/store-api-key.guard';
import { WebhookQueueService } from './webhook-queue.service';

@Controller('api/v1/ingest')
export class IngestController {
  private readonly logger = new Logger(IngestController.name);
  private static readonly UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly webhookQueue: WebhookQueueService,
  ) {}

  @Post('ping')
  @UseGuards(StoreApiKeyGuard)
  @RequireStoreScopes('ingest:write')
  async ping(@Req() req: AuthenticatedRequest) {
    const storeId = req.storeAuth?.storeId;
    const organizationId = req.storeAuth?.organizationId;
    if (storeId && organizationId) {
      await this.markConnectionVerified(storeId, organizationId);
    }

    return {
      ok: true,
      organizationId: req.storeAuth?.organizationId,
      storeId: req.storeAuth?.storeId,
      scopes: req.storeAuth?.scopes,
    };
  }

  /**
   * A ping proves the credentials and network path work.
   * It does not prove that initial synchronization is complete.
   * lastSyncedAt stays untouched until a sync run completes successfully.
   */
  private async markConnectionVerified(
    storeId: string,
    organizationId: string,
  ) {
    const now = new Date();
    await this.db
      .update(storeConnections)
      .set({
        status: 'connected',
        lastVerifiedAt: now,
        lastError: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(storeConnections.storeId, storeId),
          eq(storeConnections.organizationId, organizationId),
        ),
      );
    await this.db
      .update(stores)
      .set({
        status: 'connected',
        integratedAt: sql`coalesce(${stores.integratedAt}, now())`,
        lastErrorMessage: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(stores.id, storeId),
          eq(stores.organizationId, organizationId),
        ),
      );
  }

  @Post('webhooks/:storeId')
  async receiveWebhook(
    @Param('storeId') storeId: string,
    @Headers('x-aiem-signature') signature: string | undefined,
    @Headers('x-aiem-timestamp') timestampHeader: string | undefined,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-wc-webhook-signature') wcSignature?: string,
    @Headers('x-wc-webhook-topic') wcTopic?: string,
    @Headers('x-wc-webhook-delivery-id') wcDeliveryId?: string,
  ) {
    if (wcSignature !== undefined || wcTopic !== undefined) {
      return this.receiveWooCommerceWebhook(
        storeId,
        req,
        wcSignature,
        wcTopic,
        wcDeliveryId,
      );
    }
    if (!signature || !timestampHeader) {
      throw new UnauthorizedException('Missing webhook signature headers');
    }
    const timestampSeconds = Number(timestampHeader);
    if (!Number.isFinite(timestampSeconds)) {
      throw new UnauthorizedException('Invalid webhook timestamp');
    }
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException('Missing webhook request body');
    }

    const storeRow = await this.db
      .select({
        organizationId: stores.organizationId,
      })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);

    if (!storeRow[0]) {
      throw new NotFoundException('Store not found');
    }

    const organizationId = storeRow[0].organizationId;

    const credRows = await this.db
      .select({
        webhookSecretEncrypted: storeCredentials.webhookSecretEncrypted,
      })
      .from(storeCredentials)
      .where(
        and(
          eq(storeCredentials.storeId, storeId),
          isNull(storeCredentials.revokedAt),
        ),
      )
      .limit(1);

    const cred = credRows[0];
    if (!cred) {
      throw new NotFoundException('Active store credentials not found');
    }

    const secret = decryptSecret(
      cred.webhookSecretEncrypted,
      this.env.CREDENTIALS_ENCRYPTION_KEY,
    );
    const rawPayload = req.rawBody.toString('utf8');
    const valid = verifyWebhookSignature({
      payload: rawPayload,
      signature,
      secret,
      timestampSeconds,
    });

    if (!valid) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const envelope = parseWithZod(webhookEnvelopeSchema, req.body);
    const now = new Date();

    const inserted = await this.db
      .insert(webhookEvents)
      .values({
        organizationId: organizationId,
        storeId: storeId,
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        schemaVersion: envelope.schemaVersion,
        sourceObjectId: envelope.sourceObjectId,
        occurredAt: new Date(envelope.occurredAt),
        receivedAt: now,
        status: 'received',
        payloadJson: envelope as unknown as Record<string, unknown>,
        attempts: 0,
      })
      .onConflictDoNothing({
        target: [webhookEvents.storeId, webhookEvents.eventId],
      })
      .returning({ id: webhookEvents.id });

    if (inserted.length === 0) {
      return {
        accepted: true,
        duplicate: true,
        queued: false,
        storeId,
        eventId: envelope.eventId,
        eventType: envelope.eventType,
      };
    }

    const eventRowId = inserted[0]!.id;
    try {
      await this.webhookQueue.enqueue({
        eventRowId,
        organizationId,
        storeId,
        eventId: envelope.eventId,
        eventType: envelope.eventType,
      });
      await this.db
        .update(webhookEvents)
        .set({ status: 'queued', updatedAt: new Date() })
        .where(eq(webhookEvents.id, eventRowId));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown queue error';
      this.logger.error(
        `Failed to enqueue webhook event ${envelope.eventId} for store ${storeId}: ${message}`,
      );
      try {
        await this.db
          .update(webhookEvents)
          .set({
            status: 'failed',
            attempts: sql`${webhookEvents.attempts} + 1`,
            lastError: message.slice(0, 500),
            updatedAt: new Date(),
          })
          .where(eq(webhookEvents.id, eventRowId));
      } catch (updateError) {
        const updateMessage =
          updateError instanceof Error
            ? updateError.message
            : 'Unknown update error';
        this.logger.error(
          `Failed to mark webhook event ${envelope.eventId} as failed: ${updateMessage}`,
        );
      }
      return {
        accepted: true,
        duplicate: false,
        queued: false,
        storeId,
        eventId: envelope.eventId,
        eventType: envelope.eventType,
      };
    }

    return {
      accepted: true,
      duplicate: false,
      queued: true,
      storeId,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
    };
  }

  private async receiveWooCommerceWebhook(
    storeId: string,
    req: RawBodyRequest<Request>,
    wcSignature: string | undefined,
    wcTopic: string | undefined,
    wcDeliveryId: string | undefined,
  ) {
    if (!IngestController.UUID_RE.test(storeId)) {
      throw new NotFoundException('Store not found');
    }
    if (!wcSignature || !wcTopic) {
      throw new UnauthorizedException(
        'Missing WooCommerce webhook signature headers',
      );
    }
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException('Missing webhook request body');
    }

    const storeRows = await this.db
      .select({
        organizationId: stores.organizationId,
        platform: stores.platform,
      })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    const store = storeRows[0];
    if (!store) {
      throw new NotFoundException('Store not found');
    }
    if (store.platform !== 'woocommerce') {
      throw new BadRequestException(
        'WooCommerce webhook endpoint is only available for WooCommerce stores',
      );
    }
    const organizationId = store.organizationId;

    const connectionRows = await this.db
      .select({
        webhookSecretEncrypted:
          storeConnections.woocommerceWebhookSecretEncrypted,
      })
      .from(storeConnections)
      .where(
        and(
          eq(storeConnections.organizationId, organizationId),
          eq(storeConnections.storeId, storeId),
        ),
      )
      .limit(1);
    const encryptedSecret = connectionRows[0]?.webhookSecretEncrypted;
    if (!encryptedSecret) {
      throw new NotFoundException(
        'WooCommerce webhook is not configured for this store',
      );
    }

    let webhookSecret: string;
    try {
      webhookSecret = decryptSecret(
        encryptedSecret,
        this.env.CREDENTIALS_ENCRYPTION_KEY,
      );
    } catch {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const rawPayload = req.rawBody.toString('utf8');
    const valid = verifyWooCommerceWebhookSignature({
      payload: rawPayload,
      signature: wcSignature,
      secret: webhookSecret,
    });
    if (!valid) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawPayload);
    } catch {
      throw new BadRequestException('Invalid WooCommerce webhook payload');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadRequestException('Invalid WooCommerce webhook payload');
    }
    const payload = parsed as Record<string, unknown>;

    const topic = wcTopic.trim().toLowerCase();
    if (
      topic.length > 100 ||
      !/^[a-z0-9_]+\.[a-z0-9_]+$/.test(topic)
    ) {
      throw new BadRequestException('Invalid WooCommerce webhook topic');
    }

    let sourceObjectId: string | null = null;
    if (
      typeof payload.id === 'number' &&
      Number.isInteger(payload.id) &&
      payload.id > 0
    ) {
      sourceObjectId = String(payload.id);
    } else if (
      typeof payload.id === 'string' &&
      /^[1-9]\d*$/.test(payload.id.trim())
    ) {
      sourceObjectId = payload.id.trim();
    }
    if (!sourceObjectId) {
      throw new BadRequestException(
        'WooCommerce webhook payload is missing a valid resource id',
      );
    }

    const providedDeliveryId = wcDeliveryId?.trim();
    const eventId = providedDeliveryId
      ? providedDeliveryId.slice(0, 200)
      : `wc_${createHash('sha256').update(rawPayload).digest('hex')}`;
    const eventType = `woocommerce.${topic}`;
    const payloadJson: Record<string, unknown> = {
      provider: 'woocommerce',
      topic,
      resourceId: sourceObjectId,
    };
    if (typeof payload.type === 'string' && payload.type.trim()) {
      payloadJson.kind = payload.type.trim().toLowerCase().slice(0, 32);
    }
    if (
      typeof payload.parent_id === 'number' &&
      Number.isInteger(payload.parent_id) &&
      payload.parent_id > 0
    ) {
      payloadJson.parentId = payload.parent_id;
    }

    const now = new Date();
    const inserted = await this.db
      .insert(webhookEvents)
      .values({
        organizationId,
        storeId,
        eventId,
        eventType,
        schemaVersion: 'woocommerce-webhook-v1',
        sourceObjectId,
        occurredAt: now,
        receivedAt: now,
        status: 'received',
        payloadJson,
        attempts: 0,
      })
      .onConflictDoNothing({
        target: [webhookEvents.storeId, webhookEvents.eventId],
      })
      .returning({ id: webhookEvents.id });

    if (inserted.length === 0) {
      return {
        accepted: true,
        duplicate: true,
        queued: false,
        provider: 'woocommerce',
        storeId,
        eventId,
        eventType,
      };
    }

    const eventRowId = inserted[0]!.id;
    try {
      await this.webhookQueue.enqueue({
        eventRowId,
        organizationId,
        storeId,
        eventId,
        eventType,
      });
      await this.db
        .update(webhookEvents)
        .set({ status: 'queued', updatedAt: new Date() })
        .where(eq(webhookEvents.id, eventRowId));
    } catch {
      this.logger.error(
        `Failed to enqueue WooCommerce webhook event ${eventId} for store ${storeId}`,
      );
      try {
        await this.db
          .update(webhookEvents)
          .set({
            status: 'failed',
            attempts: sql`${webhookEvents.attempts} + 1`,
            lastError: 'Webhook queue unavailable.',
            updatedAt: new Date(),
          })
          .where(eq(webhookEvents.id, eventRowId));
      } catch {
        this.logger.error(
          `Failed to mark WooCommerce webhook event ${eventId} as failed`,
        );
      }
      return {
        accepted: true,
        duplicate: false,
        queued: false,
        provider: 'woocommerce',
        storeId,
        eventId,
        eventType,
      };
    }

    return {
      accepted: true,
      duplicate: false,
      queued: true,
      provider: 'woocommerce',
      storeId,
      eventId,
      eventType,
    };
  }
}
