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
import { verifyWebhookSignature } from '@aiem/integration-sdk';
import { webhookEnvelopeSchema } from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB } from '../../common/infrastructure.module';
import { type AuthenticatedRequest, parseWithZod } from '../../common/request.utils';
import { RequireStoreScopes, StoreApiKeyGuard } from '../../common/store-api-key.guard';
import { WebhookQueueService } from './webhook-queue.service';

@Controller('api/v1/ingest')
export class IngestController {
  private readonly logger = new Logger(IngestController.name);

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
  ) {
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
}
