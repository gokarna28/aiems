import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { generateStoreCredentials } from '@aiem/auth/credentials';
import {
  and,
  auditLogs,
  desc,
  eq,
  storeCredentials,
  stores,
  type Database,
} from '@aiem/database';
import { DEFAULT_PLATFORM_CAPABILITIES } from '@aiem/integration-sdk';
import { EntitlementService, UsageMeter } from '@aiem/entitlements';
import type { TenantContext } from '@aiem/types';
import type { CreateStoreInput } from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB } from '../../common/infrastructure.module';

@Injectable()
export class StoresService {
  private entitlementService: EntitlementService;
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {
    this.entitlementService = new EntitlementService(db);
  }

  async listStores(ctx: TenantContext) {
    const storeRows = await this.db
      .select()
      .from(stores)
      .where(eq(stores.organizationId, ctx.organizationId))
      .orderBy(desc(stores.createdAt));

    const credRows = await this.db
      .select({
        storeId: storeCredentials.storeId,
        keyPrefix: storeCredentials.keyPrefix,
        scopes: storeCredentials.scopes,
        lastUsedAt: storeCredentials.lastUsedAt,
        revokedAt: storeCredentials.revokedAt,
      })
      .from(storeCredentials)
      .where(eq(storeCredentials.organizationId, ctx.organizationId));

    return storeRows.map((store) => ({
      ...store,
      credentials: credRows
        .filter((c) => c.storeId === store.id && !c.revokedAt)
        .map(({ storeId: _s, revokedAt: _r, ...rest }) => rest),
    }));
  }

  async registerStore(ctx: TenantContext, input: CreateStoreInput) {
    // 1. Check entitlements before registration
    const entitlement = await this.entitlementService.checkStoreRegistration(
      ctx.organizationId,
      input.platform as any,
    );

    if (!entitlement.allowed) {
      throw new ConflictException(
        entitlement.message || 'Store registration is not allowed.',
      );
    }

    const existing = await this.db
      .select({ id: stores.id })
      .from(stores)
      .where(
        and(
          eq(stores.organizationId, ctx.organizationId),
          eq(stores.domain, input.domain),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException(
        'A store with this domain is already registered in this organization',
      );
    }

    const capabilities = DEFAULT_PLATFORM_CAPABILITIES[input.platform];
    const generated = generateStoreCredentials(
      this.env.CREDENTIALS_ENCRYPTION_KEY,
    );
    const scopes = ['ingest:read', 'ingest:write', 'webhooks:receive'];

    const [createdStore] = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(stores)
        .values({
          organizationId: ctx.organizationId,
          name: input.name,
          platform: input.platform,
          domain: input.domain,
          currency: input.currency,
          timezone: input.timezone,
          status: 'pending',
          capabilities,
        })
        .returning();

      const store = inserted[0]!;

      await tx.insert(storeCredentials).values({
        organizationId: ctx.organizationId,
        storeId: store.id,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        webhookSecretEncrypted: generated.webhookSecretEncrypted,
        scopes,
      });

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        storeId: store.id,
        actorType: 'user',
        actorUserId: ctx.userId,
        action: 'store.registered',
        resourceType: 'store',
        resourceId: store.id,
        metadataJson: {
          platform: input.platform,
          domain: input.domain,
          keyPrefix: generated.keyPrefix,
        },
      });

      // Record usage increment for store registration
      const usageMeter = new UsageMeter(this.db);
      await usageMeter.record({
        organizationId: ctx.organizationId,
        storeId: store.id,
        apiRequests: 0,
        aiRequests: 0,
        aiTokens: 0,
        workerJobs: 1,
        webhookEvents: 0,
        storageBytes: 0,
        now: new Date(),
      });

      return inserted;
    });

    // Raw API key and webhook secret are returned ONLY on creation.
    return {
      store: createdStore,
      credentialsOneTime: {
        apiKey: generated.rawApiKey,
        keyPrefix: generated.keyPrefix,
        webhookSecret: generated.rawWebhookSecret,
        scopes,
      },
    };
  }

  async getStoreAuditLogs(ctx: TenantContext, storeId: string) {
    const found = await this.db
      .select({ id: stores.id })
      .from(stores)
      .where(
        and(
          eq(stores.id, storeId),
          eq(stores.organizationId, ctx.organizationId),
        ),
      )
      .limit(1);

    if (found.length === 0) {
      throw new NotFoundException('Store not found in organization');
    }

    return this.db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.organizationId, ctx.organizationId),
          eq(auditLogs.storeId, storeId),
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
  }
}
