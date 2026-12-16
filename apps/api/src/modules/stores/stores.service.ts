import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  auditLogs,
  desc,
  eq,
  isNull,
  storeConnections,
  storeCredentials,
  storePairingCodes,
  stores,
  type Database,
} from '@aiem/database';
import { DEFAULT_PLATFORM_CAPABILITIES } from '@aiem/integration-sdk';
import { EntitlementService, UsageMeter } from '@aiem/entitlements';
import type { TenantContext } from '@aiem/types';
import { normalizeStoreDomain, type CreateStoreInput } from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { DEFAULT_STORE_SCOPES } from '../../common/store-scopes';
import {
  createPairingCode,
  summarizePairing,
  type PairingSummary,
} from '../pairing/pairing-code';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class StoresService {
  private entitlementService: EntitlementService;
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
  ) {
    this.entitlementService = new EntitlementService(db);
  }

  private async pairingSummaries(
    storeIds: string[],
    organizationId: string,
  ): Promise<Map<string, PairingSummary>> {
    if (storeIds.length === 0) return new Map();
    const rows = await this.db
      .select({
        storeId: storePairingCodes.storeId,
        expiresAt: storePairingCodes.expiresAt,
        consumedAt: storePairingCodes.consumedAt,
        invalidatedAt: storePairingCodes.invalidatedAt,
      })
      .from(storePairingCodes)
      .where(eq(storePairingCodes.organizationId, organizationId))
      .orderBy(desc(storePairingCodes.createdAt));

    const latest = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      if (storeIds.includes(row.storeId) && !latest.has(row.storeId)) {
        latest.set(row.storeId, row);
      }
    }
    const summaries = new Map<string, PairingSummary>();
    for (const storeId of storeIds) {
      summaries.set(storeId, summarizePairing(latest.get(storeId)));
    }
    return summaries;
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

    const pairingByStore = await this.pairingSummaries(
      storeRows.map((store) => store.id),
      ctx.organizationId,
    );

    return storeRows.map((store) => ({
      ...store,
      credentials: credRows
        .filter((c) => c.storeId === store.id && !c.revokedAt)
        .map(({ storeId: _s, revokedAt: _r, ...rest }) => rest),
      pairing: pairingByStore.get(store.id) ?? summarizePairing(undefined),
    }));
  }

  async getStore(ctx: TenantContext, storeId: string) {
    if (!UUID_RE.test(storeId)) {
      throw new NotFoundException('Store not found in organization');
    }
    const rows = await this.db
      .select()
      .from(stores)
      .where(
        and(
          eq(stores.id, storeId),
          eq(stores.organizationId, ctx.organizationId),
        ),
      )
      .limit(1);
    const store = rows[0];
    if (!store) {
      throw new NotFoundException('Store not found in organization');
    }

    const [credRows, pairingByStore] = await Promise.all([
      this.db
        .select({
          keyPrefix: storeCredentials.keyPrefix,
          scopes: storeCredentials.scopes,
          lastUsedAt: storeCredentials.lastUsedAt,
          revokedAt: storeCredentials.revokedAt,
        })
        .from(storeCredentials)
        .where(eq(storeCredentials.storeId, storeId)),
      this.pairingSummaries([storeId], ctx.organizationId),
    ]);

    return {
      ...store,
      credentials: credRows
        .filter((c) => !c.revokedAt)
        .map(({ revokedAt: _r, ...rest }) => rest),
      pairing: pairingByStore.get(storeId) ?? summarizePairing(undefined),
    };
  }

  async registerStore(ctx: TenantContext, input: CreateStoreInput) {
    if (input.platform !== 'woocommerce') {
      throw new BadRequestException(
        'Only WooCommerce stores can be connected in this release.',
      );
    }

    const normalizedDomain = normalizeStoreDomain(
      input.websiteUrl ?? input.domain ?? '',
    );
    if (!normalizedDomain) {
      throw new BadRequestException('Enter a valid WooCommerce website URL.');
    }

    // 1. Check entitlements before registration
    const entitlement = await this.entitlementService.checkStoreRegistration(
      ctx.organizationId,
      'woocommerce',
    );
    if (!entitlement.allowed) {
      throw new ConflictException(
        entitlement.message || 'Store registration is not allowed.',
      );
    }

    // 2. A store can belong to only one organization.
    const existing = await this.db
      .select({ id: stores.id, organizationId: stores.organizationId })
      .from(stores)
      .where(eq(stores.normalizedDomain, normalizedDomain))
      .limit(1);

    if (existing.length > 0) {
      if (existing[0]!.organizationId === ctx.organizationId) {
        throw new ConflictException(
          'A store with this domain is already registered in this organization',
        );
      }
      throw new ConflictException(
        'This store is already registered to another organization',
      );
    }

    const capabilities = DEFAULT_PLATFORM_CAPABILITIES.woocommerce;
    const now = new Date();
    const pairing = createPairingCode(now);

    const [createdStore] = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(stores)
        .values({
          organizationId: ctx.organizationId,
          name: input.name,
          platform: 'woocommerce',
          domain: normalizedDomain,
          normalizedDomain,
          currency: input.currency,
          timezone: input.timezone,
          status: 'pending',
          capabilities,
        })
        .returning();

      const store = inserted[0]!;

      await tx.insert(storeConnections).values({
        organizationId: ctx.organizationId,
        storeId: store.id,
        platform: 'woocommerce',
        authMode: 'woocommerce_plugin',
        status: 'pending',
        scopes: [...DEFAULT_STORE_SCOPES],
      });

      await tx.insert(storePairingCodes).values({
        organizationId: ctx.organizationId,
        storeId: store.id,
        codeHash: pairing.codeHash,
        createdByUserId: ctx.userId,
        expiresAt: pairing.expiresAt,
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
          platform: 'woocommerce',
          domain: normalizedDomain,
          pairingExpiresAt: pairing.expiresAt.toISOString(),
        },
      });

      return inserted;
    });

    const usageMeter = new UsageMeter(this.db);
    await usageMeter.record({
      organizationId: ctx.organizationId,
      storeId: createdStore.id,
      apiRequests: 0,
      aiRequests: 0,
      aiTokens: 0,
      workerJobs: 1,
      webhookEvents: 0,
      storageBytes: 0,
      now,
    });

    return {
      store: createdStore,
      pairing: {
        code: pairing.code,
        expiresAt: pairing.expiresAt.toISOString(),
      },
    };
  }

  async generatePairingCode(ctx: TenantContext, storeId: string) {
    if (!UUID_RE.test(storeId)) {
      throw new NotFoundException('Store not found in organization');
    }
    const rows = await this.db
      .select({
        id: stores.id,
        organizationId: stores.organizationId,
        status: stores.status,
      })
      .from(stores)
      .where(
        and(
          eq(stores.id, storeId),
          eq(stores.organizationId, ctx.organizationId),
        ),
      )
      .limit(1);

    const store = rows[0];
    if (!store) {
      throw new NotFoundException('Store not found in organization');
    }
    if (store.status === 'connected') {
      throw new BadRequestException('This store is already connected.');
    }

    const now = new Date();
    const pairing = createPairingCode(now);

    await this.db.transaction(async (tx) => {
      await tx
        .update(storePairingCodes)
        .set({ invalidatedAt: now })
        .where(
          and(
            eq(storePairingCodes.storeId, storeId),
            isNull(storePairingCodes.consumedAt),
            isNull(storePairingCodes.invalidatedAt),
          ),
        );

      await tx.insert(storePairingCodes).values({
        organizationId: ctx.organizationId,
        storeId,
        codeHash: pairing.codeHash,
        createdByUserId: ctx.userId,
        expiresAt: pairing.expiresAt,
        createdAt: now,
      });

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        storeId,
        actorType: 'user',
        actorUserId: ctx.userId,
        action: 'store.pairing_code.generated',
        resourceType: 'store',
        resourceId: storeId,
        metadataJson: { expiresAt: pairing.expiresAt.toISOString() },
      });
    });

    return {
      storeId,
      code: pairing.code,
      expiresAt: pairing.expiresAt.toISOString(),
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
