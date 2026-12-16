import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type Redis from 'ioredis';
import { generateStoreCredentials, hashPairingCode } from '@aiem/auth/credentials';
import {
  and,
  auditLogs,
  eq,
  gt,
  isNull,
  sql,
  storeConnections,
  storeCredentials,
  storePairingCodes,
  stores,
  type Database,
} from '@aiem/database';
import { normalizeStoreDomain, type CompletePairingInput } from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB, REDIS_CLIENT } from '../../common/infrastructure.module';
import { DEFAULT_STORE_SCOPES } from '../../common/store-scopes';

const RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
const MAX_ATTEMPTS_PER_IP = 20;
const MAX_ATTEMPTS_PER_CODE = 5;

export interface PairingCompleteResult {
  store: {
    id: string;
    name: string;
    domain: string;
    platform: string;
    status: 'connected';
  };
  organizationId: string;
  credentials: {
    apiKey: string;
    keyPrefix: string;
    webhookSecret: string;
    scopes: string[];
  };
}

@Injectable()
export class PairingService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  private async bumpAttempt(key: string, limit: number): Promise<void> {
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, RATE_LIMIT_WINDOW_SECONDS);
    }
    if (count > limit) {
      throw new HttpException(
        'Too many pairing attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async enforceRateLimit(ip: string, codeHash: string): Promise<void> {
    await this.bumpAttempt(`pairing:attempts:ip:${ip}`, MAX_ATTEMPTS_PER_IP);
    await this.bumpAttempt(
      `pairing:attempts:code:${codeHash}`,
      MAX_ATTEMPTS_PER_CODE,
    );
  }

  async complete(
    input: CompletePairingInput,
    ip = 'unknown',
  ): Promise<PairingCompleteResult> {
    const codeHash = hashPairingCode(input.code);
    await this.enforceRateLimit(ip, codeHash);

    const rows = await this.db
      .select({
        codeId: storePairingCodes.id,
        organizationId: storePairingCodes.organizationId,
        storeId: storePairingCodes.storeId,
        expiresAt: storePairingCodes.expiresAt,
        consumedAt: storePairingCodes.consumedAt,
        invalidatedAt: storePairingCodes.invalidatedAt,
        storeName: stores.name,
        storeDomain: stores.normalizedDomain,
        storePlatform: stores.platform,
        storeStatus: stores.status,
        storeOrganizationId: stores.organizationId,
      })
      .from(storePairingCodes)
      .innerJoin(stores, eq(storePairingCodes.storeId, stores.id))
      .where(eq(storePairingCodes.codeHash, codeHash))
      .limit(1);

    const row = rows[0];
    const now = new Date();
    if (
      !row ||
      row.consumedAt ||
      row.invalidatedAt ||
      row.expiresAt.getTime() <= now.getTime()
    ) {
      throw new BadRequestException('Invalid or expired pairing code.');
    }
    if (row.organizationId !== row.storeOrganizationId) {
      throw new BadRequestException('Invalid or expired pairing code.');
    }
    if (row.storePlatform !== 'woocommerce') {
      throw new BadRequestException(
        'This store platform is not supported by the connector.',
      );
    }
    if (row.storeStatus === 'connected') {
      throw new BadRequestException('This store is already connected.');
    }

    if (!input.siteUrl || !input.siteUrl.trim()) {
      throw new BadRequestException('Store website URL is required for pairing.');
    }
    const normalizedSiteUrl = normalizeStoreDomain(input.siteUrl);
    if (!normalizedSiteUrl) {
      throw new BadRequestException('Invalid store website URL.');
    }
    if (normalizedSiteUrl !== row.storeDomain) {
      throw new BadRequestException(
        'Store website URL does not match the registered store.',
      );
    }

    const generated = generateStoreCredentials(
      this.env.CREDENTIALS_ENCRYPTION_KEY,
    );
    const scopes = [...DEFAULT_STORE_SCOPES];

    await this.db.transaction(async (tx) => {
      const consumed = await tx
        .update(storePairingCodes)
        .set({ consumedAt: now })
        .where(
          and(
            eq(storePairingCodes.id, row.codeId),
            isNull(storePairingCodes.consumedAt),
            isNull(storePairingCodes.invalidatedAt),
            gt(storePairingCodes.expiresAt, now),
          ),
        )
        .returning({ id: storePairingCodes.id });

      if (consumed.length === 0) {
        throw new BadRequestException('Invalid or expired pairing code.');
      }

      await tx
        .update(storePairingCodes)
        .set({ invalidatedAt: now })
        .where(
          and(
            eq(storePairingCodes.storeId, row.storeId),
            isNull(storePairingCodes.consumedAt),
            isNull(storePairingCodes.invalidatedAt),
          ),
        );

      await tx.insert(storeCredentials).values({
        organizationId: row.organizationId,
        storeId: row.storeId,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        webhookSecretEncrypted: generated.webhookSecretEncrypted,
        scopes,
      });

      await tx
        .update(stores)
        .set({
          status: 'connected',
          integratedAt: sql`coalesce(${stores.integratedAt}, now())`,
          lastErrorMessage: null,
          updatedAt: now,
        })
        .where(eq(stores.id, row.storeId));

      const existingConnection = await tx
        .select({ id: storeConnections.id })
        .from(storeConnections)
        .where(eq(storeConnections.storeId, row.storeId))
        .limit(1);

      const connectionValues = {
        platform: row.storePlatform,
        authMode: 'woocommerce_plugin' as const,
        status: 'connected' as const,
        externalStoreId: normalizedSiteUrl,
        scopes,
        connectedAt: now,
        lastVerifiedAt: now,
        lastError: null,
        updatedAt: now,
      };

      if (existingConnection[0]) {
        await tx
          .update(storeConnections)
          .set(connectionValues)
          .where(eq(storeConnections.id, existingConnection[0].id));
      } else {
        await tx.insert(storeConnections).values({
          organizationId: row.organizationId,
          storeId: row.storeId,
          ...connectionValues,
        });
      }

      await tx.insert(auditLogs).values({
        organizationId: row.organizationId,
        storeId: row.storeId,
        actorType: 'system',
        action: 'store.paired',
        resourceType: 'store',
        resourceId: row.storeId,
        metadataJson: {
          keyPrefix: generated.keyPrefix,
          siteUrl: normalizedSiteUrl,
          pluginVersion: input.pluginVersion ?? null,
          woocommerceVersion: input.woocommerceVersion ?? null,
        },
      });
    });

    return {
      store: {
        id: row.storeId,
        name: row.storeName,
        domain: row.storeDomain,
        platform: row.storePlatform,
        status: 'connected',
      },
      organizationId: row.organizationId,
      credentials: {
        apiKey: generated.rawApiKey,
        keyPrefix: generated.keyPrefix,
        webhookSecret: generated.rawWebhookSecret,
        scopes,
      },
    };
  }
}
