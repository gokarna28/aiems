import {
  BadRequestException,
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
  ilike,
  inArray,
  isNull,
  or,
  organization,
  sql,
  storeCredentials,
  stores,
  syncRuns,
  user as userTable,
  type Database,
} from '@aiem/database';
import type { AdminContext, StorePlatform, StoreStatus } from '@aiem/types';
import type {
  AdminStoreListQuery,
  UpdateStoreStatusInput,
} from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';

const COUNT = sql<number>`count(*)::int`;

const STORE_STATUSES: StoreStatus[] = [
  'pending',
  'connected',
  'syncing',
  'error',
  'disconnected',
];

const STORE_PLATFORMS: StorePlatform[] = [
  'woocommerce',
  'shopify',
  'laravel',
  'nextjs',
  'custom',
  'other',
  'sandbox',
];

const DEFAULT_SCOPES = ['ingest:read', 'ingest:write', 'webhooks:receive'];

export interface StoreListItem {
  id: string;
  name: string;
  platform: StorePlatform;
  domain: string;
  currency: string;
  status: StoreStatus;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  organizationStatus: string;
  lastSyncedAt: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
  activeKeyPrefix: string | null;
  activeCredentialCount: number;
}

export interface StoreListResult {
  items: StoreListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: StoreStatus[];
    platforms: StorePlatform[];
  };
}

export interface StoreDetail {
  store: {
    id: string;
    name: string;
    platform: StorePlatform;
    domain: string;
    currency: string;
    timezone: string;
    status: StoreStatus;
    capabilities: unknown;
    lastSyncedAt: string | null;
    integratedAt: string | null;
    lastErrorMessage: string | null;
    createdAt: string;
    updatedAt: string;
  };
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
    businessEmail: string | null;
  };
  credentials: Array<{
    id: string;
    keyPrefix: string;
    scopes: string[];
    lastUsedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
  }>;
  syncRuns: Array<{
    id: string;
    syncType: string;
    status: string;
    itemsProcessed: number;
    errorMessage: string | null;
    startedAt: string;
    completedAt: string | null;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    actorEmail: string | null;
    ipAddress: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

@Injectable()
export class AdminStoresService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly audit: AdminAuditService,
  ) {}

  async list(query: AdminStoreListQuery): Promise<StoreListResult> {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          ilike(stores.name, term),
          ilike(stores.domain, term),
          ilike(organization.name, term),
        ),
      );
    }
    if (query.status) {
      conditions.push(eq(stores.status, query.status));
    }
    if (query.platform) {
      conditions.push(eq(stores.platform, query.platform));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [totalRows, storeRows] = await Promise.all([
      this.db
        .select({ value: COUNT })
        .from(stores)
        .innerJoin(organization, eq(stores.organizationId, organization.id))
        .where(where)
        .then((rows) => rows[0]?.value ?? 0),
      this.db
        .select({
          id: stores.id,
          name: stores.name,
          platform: stores.platform,
          domain: stores.domain,
          currency: stores.currency,
          status: stores.status,
          organizationId: stores.organizationId,
          lastSyncedAt: stores.lastSyncedAt,
          lastErrorMessage: stores.lastErrorMessage,
          createdAt: stores.createdAt,
          organizationName: organization.name,
          organizationSlug: organization.slug,
          organizationStatus: organization.registrationStatus,
        })
        .from(stores)
        .innerJoin(organization, eq(stores.organizationId, organization.id))
        .where(where)
        .orderBy(desc(stores.createdAt))
        .limit(query.pageSize)
        .offset(offset),
    ]);

    const ids = storeRows.map((row) => row.id);
    const credRows =
      ids.length === 0
        ? []
        : await this.db
            .select({
              storeId: storeCredentials.storeId,
              keyPrefix: storeCredentials.keyPrefix,
              createdAt: storeCredentials.createdAt,
            })
            .from(storeCredentials)
            .where(
              and(
                inArray(storeCredentials.storeId, ids),
                isNull(storeCredentials.revokedAt),
              ),
            )
            .orderBy(desc(storeCredentials.createdAt));

    const activeByStore = new Map<string, (typeof credRows)[number][]>();
    for (const row of credRows) {
      const list = activeByStore.get(row.storeId) ?? [];
      list.push(row);
      activeByStore.set(row.storeId, list);
    }

    const items: StoreListItem[] = storeRows.map((row) => {
      const active = activeByStore.get(row.id) ?? [];
      return {
        id: row.id,
        name: row.name,
        platform: row.platform,
        domain: row.domain,
        currency: row.currency,
        status: row.status,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        organizationSlug: row.organizationSlug,
        organizationStatus: row.organizationStatus,
        lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
        lastErrorMessage: row.lastErrorMessage,
        createdAt: row.createdAt.toISOString(),
        activeKeyPrefix: active[0]?.keyPrefix ?? null,
        activeCredentialCount: active.length,
      };
    });

    return {
      items,
      total: totalRows,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(Math.ceil(totalRows / query.pageSize), 1),
      filters: {
        statuses: STORE_STATUSES,
        platforms: STORE_PLATFORMS,
      },
    };
  }

  async get(id: string): Promise<StoreDetail> {
    const rows = await this.db
      .select({
        id: stores.id,
        name: stores.name,
        platform: stores.platform,
        domain: stores.domain,
        currency: stores.currency,
        timezone: stores.timezone,
        status: stores.status,
        capabilities: stores.capabilities,
        lastSyncedAt: stores.lastSyncedAt,
        integratedAt: stores.integratedAt,
        lastErrorMessage: stores.lastErrorMessage,
        createdAt: stores.createdAt,
        updatedAt: stores.updatedAt,
        organizationId: organization.id,
        organizationName: organization.name,
        organizationSlug: organization.slug,
        organizationStatus: organization.registrationStatus,
        organizationEmail: organization.businessEmail,
      })
      .from(stores)
      .innerJoin(organization, eq(stores.organizationId, organization.id))
      .where(eq(stores.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new NotFoundException('Store not found');
    }

    const [credRows, syncRows, auditRows] = await Promise.all([
      this.db
        .select({
          id: storeCredentials.id,
          keyPrefix: storeCredentials.keyPrefix,
          scopes: storeCredentials.scopes,
          lastUsedAt: storeCredentials.lastUsedAt,
          revokedAt: storeCredentials.revokedAt,
          createdAt: storeCredentials.createdAt,
        })
        .from(storeCredentials)
        .where(eq(storeCredentials.storeId, id))
        .orderBy(desc(storeCredentials.createdAt)),
      this.db
        .select({
          id: syncRuns.id,
          syncType: syncRuns.syncType,
          status: syncRuns.status,
          itemsProcessed: syncRuns.itemsProcessed,
          errorMessage: syncRuns.errorMessage,
          startedAt: syncRuns.startedAt,
          completedAt: syncRuns.completedAt,
        })
        .from(syncRuns)
        .where(eq(syncRuns.storeId, id))
        .orderBy(desc(syncRuns.startedAt))
        .limit(25),
      this.db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          actorRole: auditLogs.actorRole,
          actorEmail: userTable.email,
          ipAddress: auditLogs.ipAddress,
          metadata: auditLogs.metadataJson,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(userTable, eq(auditLogs.actorUserId, userTable.id))
        .where(
          or(
            eq(auditLogs.storeId, id),
            and(
              eq(auditLogs.resourceType, 'store'),
              eq(auditLogs.resourceId, id),
            ),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    return {
      store: {
        id: row.id,
        name: row.name,
        platform: row.platform,
        domain: row.domain,
        currency: row.currency,
        timezone: row.timezone,
        status: row.status,
        capabilities: row.capabilities,
        lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
        integratedAt: row.integratedAt?.toISOString() ?? null,
        lastErrorMessage: row.lastErrorMessage,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
      organization: {
        id: row.organizationId,
        name: row.organizationName,
        slug: row.organizationSlug,
        registrationStatus: row.organizationStatus,
        businessEmail: row.organizationEmail,
      },
      credentials: credRows.map((cred) => ({
        ...cred,
        lastUsedAt: cred.lastUsedAt?.toISOString() ?? null,
        revokedAt: cred.revokedAt?.toISOString() ?? null,
        createdAt: cred.createdAt.toISOString(),
      })),
      syncRuns: syncRows.map((run) => ({
        ...run,
        startedAt: run.startedAt.toISOString(),
        completedAt: run.completedAt?.toISOString() ?? null,
      })),
      auditLogs: auditRows.map((entry) => ({
        ...entry,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  }

  async updateStatus(params: {
    id: string;
    input: UpdateStoreStatusInput;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, input, admin, ipAddress } = params;
    const existing = await this.db
      .select({
        id: stores.id,
        organizationId: stores.organizationId,
        status: stores.status,
        lastErrorMessage: stores.lastErrorMessage,
      })
      .from(stores)
      .where(eq(stores.id, id))
      .limit(1);

    const target = existing[0];
    if (!target) {
      throw new NotFoundException('Store not found');
    }

    const now = new Date();
    const nextErrorMessage =
      input.status === 'error'
        ? input.lastErrorMessage?.trim() || target.lastErrorMessage || null
        : null;

    const updated = await this.db
      .update(stores)
      .set({
        status: input.status,
        lastErrorMessage: nextErrorMessage,
        updatedAt: now,
      })
      .where(eq(stores.id, id))
      .returning({
        id: stores.id,
        organizationId: stores.organizationId,
        name: stores.name,
        status: stores.status,
        lastErrorMessage: stores.lastErrorMessage,
        lastSyncedAt: stores.lastSyncedAt,
        updatedAt: stores.updatedAt,
      });

    await this.audit.record({
      actor: admin,
      action: 'store.status.updated',
      resourceType: 'store',
      resourceId: id,
      organizationId: target.organizationId,
      storeId: id,
      ipAddress,
      metadata: {
        previous: {
          status: target.status,
          lastErrorMessage: target.lastErrorMessage,
        },
        next: { status: input.status, lastErrorMessage: nextErrorMessage },
      },
    });

    const row = updated[0]!;
    return {
      ...row,
      lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async rotateCredentials(params: {
    id: string;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, admin, ipAddress } = params;
    const existing = await this.db
      .select({
        id: stores.id,
        organizationId: stores.organizationId,
      })
      .from(stores)
      .where(eq(stores.id, id))
      .limit(1);

    const target = existing[0];
    if (!target) {
      throw new NotFoundException('Store not found');
    }

    const active = await this.db
      .select({
        id: storeCredentials.id,
        keyPrefix: storeCredentials.keyPrefix,
        scopes: storeCredentials.scopes,
      })
      .from(storeCredentials)
      .where(
        and(
          eq(storeCredentials.storeId, id),
          isNull(storeCredentials.revokedAt),
        ),
      )
      .orderBy(desc(storeCredentials.createdAt));

    const scopes = active[0]?.scopes ?? DEFAULT_SCOPES;
    const generated = generateStoreCredentials(
      this.env.CREDENTIALS_ENCRYPTION_KEY,
    );
    const now = new Date();

    const inserted = await this.db.transaction(async (tx) => {
      await tx
        .update(storeCredentials)
        .set({ revokedAt: now })
        .where(
          and(
            eq(storeCredentials.storeId, id),
            isNull(storeCredentials.revokedAt),
          ),
        );

      const rows = await tx
        .insert(storeCredentials)
        .values({
          organizationId: target.organizationId,
          storeId: id,
          keyPrefix: generated.keyPrefix,
          keyHash: generated.keyHash,
          webhookSecretEncrypted: generated.webhookSecretEncrypted,
          scopes,
        })
        .returning({
          id: storeCredentials.id,
          keyPrefix: storeCredentials.keyPrefix,
          scopes: storeCredentials.scopes,
          createdAt: storeCredentials.createdAt,
        });

      return rows[0]!;
    });

    await this.audit.record({
      actor: admin,
      action: 'store.credentials.rotated',
      resourceType: 'store',
      resourceId: id,
      organizationId: target.organizationId,
      storeId: id,
      ipAddress,
      metadata: {
        previousKeyPrefixes: active.map((cred) => cred.keyPrefix),
        revokedCount: active.length,
        newKeyPrefix: generated.keyPrefix,
      },
    });

    // Raw API key and webhook secret are returned ONLY on rotation.
    return {
      credential: {
        id: inserted.id,
        keyPrefix: inserted.keyPrefix,
        scopes: inserted.scopes,
        createdAt: inserted.createdAt.toISOString(),
      },
      credentialsOneTime: {
        apiKey: generated.rawApiKey,
        keyPrefix: generated.keyPrefix,
        webhookSecret: generated.rawWebhookSecret,
        scopes,
      },
    };
  }

  async revokeCredentials(params: {
    id: string;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, admin, ipAddress } = params;
    const existing = await this.db
      .select({
        id: stores.id,
        organizationId: stores.organizationId,
      })
      .from(stores)
      .where(eq(stores.id, id))
      .limit(1);

    const target = existing[0];
    if (!target) {
      throw new NotFoundException('Store not found');
    }

    const active = await this.db
      .select({
        id: storeCredentials.id,
        keyPrefix: storeCredentials.keyPrefix,
      })
      .from(storeCredentials)
      .where(
        and(
          eq(storeCredentials.storeId, id),
          isNull(storeCredentials.revokedAt),
        ),
      );

    if (active.length === 0) {
      throw new BadRequestException(
        'This store has no active credentials to revoke',
      );
    }

    const now = new Date();
    await this.db
      .update(storeCredentials)
      .set({ revokedAt: now })
      .where(
        and(
          eq(storeCredentials.storeId, id),
          isNull(storeCredentials.revokedAt),
        ),
      );

    await this.audit.record({
      actor: admin,
      action: 'store.credentials.revoked',
      resourceType: 'store',
      resourceId: id,
      organizationId: target.organizationId,
      storeId: id,
      ipAddress,
      metadata: {
        revokedKeyPrefixes: active.map((cred) => cred.keyPrefix),
        revokedCount: active.length,
      },
    });

    return {
      storeId: id,
      revokedCount: active.length,
      revokedKeyPrefixes: active.map((cred) => cred.keyPrefix),
      revokedAt: now.toISOString(),
    };
  }
}
