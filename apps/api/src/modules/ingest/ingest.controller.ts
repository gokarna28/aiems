import {
  Body,
  Controller,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { decryptSecret } from '@aiem/auth/credentials';
import { and, eq, isNull, sql, storeCredentials, stores, type Database, webhookEvents } from '@aiem/database';
import { verifyWebhookSignature } from '@aiem/integration-sdk';
import { webhookEnvelopeSchema } from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB } from '../../common/infrastructure.module';
import { type AuthenticatedRequest, parseWithZod } from '../../common/request.utils';
import { RequireStoreScopes, StoreApiKeyGuard } from '../../common/store-api-key.guard';

@Controller('api/v1/ingest')
export class IngestController {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Post('ping')
  @UseGuards(StoreApiKeyGuard)
  @RequireStoreScopes('ingest:write')
  async ping(@Req() req: AuthenticatedRequest) {
    const storeId = req.storeAuth?.storeId;
    if (storeId) {
      await this.markStoreConnected(storeId);
    }

    return {
      ok: true,
      organizationId: req.storeAuth?.organizationId,
      storeId: req.storeAuth?.storeId,
      scopes: req.storeAuth?.scopes,
    };
  }

  private async markStoreConnected(storeId: string) {
    const now = new Date();
    await this.db
      .update(stores)
      .set({
        status: 'connected',
        lastSyncedAt: now,
        integratedAt: sql`coalesce(${stores.integratedAt}, now())`,
        lastErrorMessage: null,
        updatedAt: now,
      })
      .where(eq(stores.id, storeId));
  }

  @Post('webhooks/:storeId')
  async receiveWebhook(
    @Param('storeId') storeId: string,
    @Headers('x-aiem-signature') signature: string | undefined,
    @Headers('x-aiem-timestamp') timestampHeader: string | undefined,
    @Body() body: unknown,
  ) {
    if (!signature || !timestampHeader) {
      throw new UnauthorizedException('Missing webhook signature headers');
    }
    const timestampSeconds = Number(timestampHeader);
    if (!Number.isFinite(timestampSeconds)) {
      throw new UnauthorizedException('Invalid webhook timestamp');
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
    const serialized = JSON.stringify(body ?? {});
    const valid = verifyWebhookSignature({
      payload: serialized,
      signature,
      secret,
      timestampSeconds,
    });

    if (!valid) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    const envelope = parseWithZod(webhookEnvelopeSchema, body);
    const now = new Date();
    await this.markStoreConnected(storeId);
    await this.db.insert(webhookEvents).values({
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
    });
    return {
      accepted: true,
      storeId,
      eventId: envelope.eventId,
      eventType: envelope.eventType,
    };
  }
}
