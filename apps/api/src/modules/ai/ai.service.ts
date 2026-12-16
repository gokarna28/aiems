import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AdminContext, AiConnectionStatus, AiProviderId } from '@aiem/types';
import { decryptSecret, encryptSecret } from '@aiem/auth/credentials';
import {
  aiProviderConfigs,
  and,
  eq,
  user as userTable,
  type Database,
} from '@aiem/database';
import type {
  SetAiApiKeyInput,
  UpdateAiConfigInput,
} from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from '../admin/admin-audit.service';
import {
  AiProviderError,
  type AiConnectionTestResult,
  type AiConnectionTestStage,
  type AiGenerationRequest,
  type AiGenerationResult,
  type AiModelInfo,
  type AiProviderMetadata,
} from './ai-provider.interface';
import { AiProviderFactory } from './ai-provider.factory';
import { DEFAULT_GEMINI_MODEL } from './providers/gemini.provider';

const DEFAULT_PROVIDER: AiProviderId = 'gemini';
const API_KEY_MASK = '••••••••';
const HEX_KEY_PATTERN = /^[0-9a-fA-F]{64}$/;

interface ConfigRow {
  provider: AiProviderId;
  model: string;
  enabled: boolean;
  apiKeyEncrypted: string | null;
  apiKeyUpdatedAt: Date | null;
  configVersion: string;
  connectionStatus: AiConnectionStatus;
  connectionError: string | null;
  lastTestErrorCode: string | null;
  lastTestDurationMs: number | null;
  lastTestedAt: Date | null;
  lastConnectedAt: Date | null;
  updatedAt: Date;
  updatedByEmail: string | null;
}

export interface AiConfigView {
  provider: AiProviderId;
  availableProviders: AiProviderMetadata[];
  model: string;
  enabled: boolean;
  apiKeyConfigured: boolean;
  apiKeyMasked: string | null;
  apiKeyUpdatedAt: string | null;
  connectionStatus: AiConnectionStatus;
  connectionError: string | null;
  lastTestErrorCode: string | null;
  lastTestDurationMs: number | null;
  lastTestedAt: string | null;
  lastConnectedAt: string | null;
  updatedAt: string | null;
  updatedByEmail: string | null;
  encryptionConfigured: boolean;
}

export interface AiConnectionTestResponse {
  success: boolean;
  code: string | null;
  message: string;
  provider: AiProviderId;
  model: string;
  httpStatus: number | null;
  durationMs: number;
  failedStage: AiConnectionTestStage | null;
  lastTestedAt: string;
  lastConnectedAt: string | null;
}

function resetConnectionFields(configVersion: string) {
  return {
    configVersion,
    connectionStatus: 'untested' as const,
    connectionError: null,
    lastTestErrorCode: null,
    lastTestDurationMs: null,
    lastTestedAt: null,
    lastConnectedAt: null,
  };
}

@Injectable()
export class AiService {
  private readonly testsInFlight = new Set<AiProviderId>();

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly providers: AiProviderFactory,
    private readonly audit: AdminAuditService,
  ) {}

  private defaultModel(): string {
    const configured = this.env.GEMINI_DEFAULT_MODEL?.trim();
    return configured || DEFAULT_GEMINI_MODEL;
  }

  private encryptionConfigured(): boolean {
    const key = this.env.AI_CREDENTIALS_ENCRYPTION_KEY?.trim() ?? '';
    return HEX_KEY_PATTERN.test(key);
  }

  private requireEncryptionKey(): string {
    const key = this.env.AI_CREDENTIALS_ENCRYPTION_KEY?.trim() ?? '';
    if (!HEX_KEY_PATTERN.test(key)) {
      throw new ServiceUnavailableException(
        'AI credential encryption is not configured. Set AI_CREDENTIALS_ENCRYPTION_KEY to a 64-character hex key (see .env.example).',
      );
    }
    return key;
  }

  private decryptStoredKey(ciphertext: string): string {
    const key = this.requireEncryptionKey();
    try {
      return decryptSecret(ciphertext, key);
    } catch {
      throw new ServiceUnavailableException(
        'The stored AI credential cannot be decrypted. Check AI_CREDENTIALS_ENCRYPTION_KEY.',
      );
    }
  }

  private async getRow(provider: AiProviderId): Promise<ConfigRow | null> {
    const rows = await this.db
      .select({
        provider: aiProviderConfigs.provider,
        model: aiProviderConfigs.model,
        enabled: aiProviderConfigs.enabled,
        apiKeyEncrypted: aiProviderConfigs.apiKeyEncrypted,
        apiKeyUpdatedAt: aiProviderConfigs.apiKeyUpdatedAt,
        configVersion: aiProviderConfigs.configVersion,
        connectionStatus: aiProviderConfigs.connectionStatus,
        connectionError: aiProviderConfigs.connectionError,
        lastTestErrorCode: aiProviderConfigs.lastTestErrorCode,
        lastTestDurationMs: aiProviderConfigs.lastTestDurationMs,
        lastTestedAt: aiProviderConfigs.lastTestedAt,
        lastConnectedAt: aiProviderConfigs.lastConnectedAt,
        updatedAt: aiProviderConfigs.updatedAt,
        updatedByEmail: userTable.email,
      })
      .from(aiProviderConfigs)
      .leftJoin(
        userTable,
        eq(aiProviderConfigs.updatedByUserId, userTable.id),
      )
      .where(eq(aiProviderConfigs.provider, provider))
      .limit(1);
    return rows[0] ?? null;
  }

  private toView(row: ConfigRow | null): AiConfigView {
    return {
      provider: row?.provider ?? DEFAULT_PROVIDER,
      availableProviders: this.providers.listMetadata(),
      model: row?.model ?? this.defaultModel(),
      enabled: row?.enabled ?? false,
      apiKeyConfigured: Boolean(row?.apiKeyEncrypted),
      apiKeyMasked: row?.apiKeyEncrypted ? API_KEY_MASK : null,
      apiKeyUpdatedAt: row?.apiKeyUpdatedAt?.toISOString() ?? null,
      connectionStatus: row?.connectionStatus ?? 'untested',
      connectionError: row?.connectionError ?? null,
      lastTestErrorCode: row?.lastTestErrorCode ?? null,
      lastTestDurationMs: row?.lastTestDurationMs ?? null,
      lastTestedAt: row?.lastTestedAt?.toISOString() ?? null,
      lastConnectedAt: row?.lastConnectedAt?.toISOString() ?? null,
      updatedAt: row?.updatedAt?.toISOString() ?? null,
      updatedByEmail: row?.updatedByEmail ?? null,
      encryptionConfigured: this.encryptionConfigured(),
    };
  }

  async getConfig(): Promise<AiConfigView> {
    const row = await this.getRow(DEFAULT_PROVIDER);
    return this.toView(row);
  }

  async updateConfig(params: {
    input: UpdateAiConfigInput;
    admin: AdminContext;
    ipAddress?: string;
  }): Promise<AiConfigView> {
    const { input, admin, ipAddress } = params;
    const providerId = input.provider ?? DEFAULT_PROVIDER;
    if (!this.providers.has(providerId)) {
      throw new BadRequestException(`Unsupported AI provider: ${providerId}`);
    }
    const existing = await this.getRow(providerId);
    const currentModel = existing?.model ?? this.defaultModel();
    const nextModel = input.model ?? currentModel;
    const modelChanged = nextModel !== currentModel;
    const wantsEnabled = input.enabled === true;

    if (wantsEnabled) {
      if (!existing?.apiKeyEncrypted) {
        throw new BadRequestException(
          'Save a Gemini API key before enabling AI.',
        );
      }
      if (modelChanged) {
        throw new BadRequestException(
          'Changing the model disables AI. Test the connection with the new model before enabling AI.',
        );
      }
      if (
        existing.connectionStatus !== 'success' ||
        !existing.lastConnectedAt
      ) {
        throw new BadRequestException(
          'Test the connection successfully with the saved key and model before enabling AI.',
        );
      }
    }

    const nextEnabled = modelChanged
      ? false
      : (input.enabled ?? existing?.enabled ?? false);
    const nextVersion = modelChanged
      ? randomUUID()
      : (existing?.configVersion ?? randomUUID());
    const now = new Date();

    if (existing) {
      const patch = {
        model: nextModel,
        enabled: nextEnabled,
        updatedByUserId: admin.userId,
        updatedAt: now,
        ...(modelChanged ? resetConnectionFields(nextVersion) : {}),
      };
      const updated = await this.db
        .update(aiProviderConfigs)
        .set(patch)
        .where(
          and(
            eq(aiProviderConfigs.provider, providerId),
            eq(aiProviderConfigs.configVersion, existing.configVersion),
          ),
        )
        .returning({ provider: aiProviderConfigs.provider });
      if (updated.length === 0) {
        throw new ConflictException(
          'AI configuration changed during the update. Reload the page and try again.',
        );
      }
    } else {
      const inserted = await this.db
        .insert(aiProviderConfigs)
        .values({
          provider: providerId,
          model: nextModel,
          enabled: nextEnabled,
          updatedByUserId: admin.userId,
          createdAt: now,
          updatedAt: now,
          ...resetConnectionFields(nextVersion),
        })
        .onConflictDoNothing()
        .returning({ provider: aiProviderConfigs.provider });
      if (inserted.length === 0) {
        throw new ConflictException(
          'AI configuration changed during the update. Reload the page and try again.',
        );
      }
    }

    await this.audit.record({
      actor: admin,
      action: 'platform.ai.config.updated',
      resourceType: 'ai_provider_config',
      resourceId: providerId,
      ipAddress,
      metadata: {
        previous: {
          provider: existing?.provider ?? providerId,
          model: currentModel,
          enabled: existing?.enabled ?? false,
        },
        next: {
          provider: providerId,
          model: nextModel,
          enabled: nextEnabled,
        },
      },
    });

    return this.getConfig();
  }

  async setApiKey(params: {
    input: SetAiApiKeyInput;
    admin: AdminContext;
    ipAddress?: string;
  }): Promise<AiConfigView> {
    const { input, admin, ipAddress } = params;
    const encryptionKey = this.requireEncryptionKey();
    const encrypted = encryptSecret(input.apiKey, encryptionKey);
    const existing = await this.getRow(DEFAULT_PROVIDER);
    const now = new Date();
    const model = existing?.model ?? this.defaultModel();
    const replaced = Boolean(existing?.apiKeyEncrypted);
    const nextVersion = randomUUID();
    const reset = resetConnectionFields(nextVersion);

    await this.db
      .insert(aiProviderConfigs)
      .values({
        provider: DEFAULT_PROVIDER,
        model,
        enabled: false,
        apiKeyEncrypted: encrypted,
        apiKeyUpdatedAt: now,
        updatedByUserId: admin.userId,
        createdAt: now,
        updatedAt: now,
        ...reset,
      })
      .onConflictDoUpdate({
        target: aiProviderConfigs.provider,
        set: {
          apiKeyEncrypted: encrypted,
          apiKeyUpdatedAt: now,
          enabled: false,
          updatedByUserId: admin.userId,
          updatedAt: now,
          ...reset,
        },
      });

    await this.audit.record({
      actor: admin,
      action: replaced
        ? 'platform.ai.api_key.replaced'
        : 'platform.ai.api_key.configured',
      resourceType: 'ai_provider_config',
      resourceId: DEFAULT_PROVIDER,
      ipAddress,
      metadata: {
        provider: DEFAULT_PROVIDER,
        apiKeyConfigured: true,
        replaced,
        enabled: false,
      },
    });

    return this.getConfig();
  }

  async removeApiKey(params: {
    admin: AdminContext;
    ipAddress?: string;
  }): Promise<AiConfigView> {
    const { admin, ipAddress } = params;
    const existing = await this.getRow(DEFAULT_PROVIDER);
    if (!existing?.apiKeyEncrypted) {
      throw new BadRequestException('No AI API key is configured.');
    }
    const now = new Date();
    const nextVersion = randomUUID();
    await this.db
      .update(aiProviderConfigs)
      .set({
        apiKeyEncrypted: null,
        apiKeyUpdatedAt: null,
        enabled: false,
        ...resetConnectionFields(nextVersion),
        updatedByUserId: admin.userId,
        updatedAt: now,
      })
      .where(eq(aiProviderConfigs.provider, DEFAULT_PROVIDER));

    await this.audit.record({
      actor: admin,
      action: 'platform.ai.api_key.removed',
      resourceType: 'ai_provider_config',
      resourceId: DEFAULT_PROVIDER,
      ipAddress,
      metadata: {
        provider: DEFAULT_PROVIDER,
        apiKeyConfigured: false,
        enabled: false,
      },
    });

    return this.getConfig();
  }

  async testConnection(params: {
    admin: AdminContext;
    ipAddress?: string;
  }): Promise<AiConnectionTestResponse> {
    const { admin, ipAddress } = params;
    const existing = await this.getRow(DEFAULT_PROVIDER);
    if (!existing?.apiKeyEncrypted) {
      throw new BadRequestException(
        'Save a Gemini API key before testing the connection.',
      );
    }
    if (this.testsInFlight.has(existing.provider)) {
      throw new ConflictException(
        'A connection test is already running. Wait for it to finish and try again.',
      );
    }

    const testedProvider = existing.provider;
    const testedModel = existing.model;
    const testedVersion = existing.configVersion;
    const testedCiphertext = existing.apiKeyEncrypted;
    const apiKey = this.decryptStoredKey(testedCiphertext);
    const provider = this.providers.get(testedProvider);
    const now = new Date();
    const stillCurrent = () =>
      and(
        eq(aiProviderConfigs.provider, testedProvider),
        eq(aiProviderConfigs.configVersion, testedVersion),
        eq(aiProviderConfigs.model, testedModel),
        eq(aiProviderConfigs.apiKeyEncrypted, testedCiphertext),
      );

    this.testsInFlight.add(testedProvider);
    try {
      let result: AiConnectionTestResult;
      try {
        result = await provider.testConnection(apiKey, testedModel);
      } catch (error) {
        const providerError =
          error instanceof AiProviderError ? error : null;
        result = {
          ok: false,
          provider: testedProvider,
          model: testedModel,
          errorCode: providerError?.code ?? 'unknown',
          httpStatus: providerError?.status ?? null,
          message: providerError?.message ?? 'Connection test failed. Try again.',
          failedStage: null,
          usage: null,
          durationMs: 0,
          testedAt: now.toISOString(),
        };
      }

      const durationMs = Math.max(0, Math.round(result.durationMs));

      if (result.ok) {
        const updated = await this.db
          .update(aiProviderConfigs)
          .set({
            connectionStatus: 'success',
            connectionError: null,
            lastTestErrorCode: null,
            lastTestDurationMs: durationMs,
            lastTestedAt: now,
            lastConnectedAt: now,
            updatedByUserId: admin.userId,
            updatedAt: now,
          })
          .where(stillCurrent())
          .returning({ provider: aiProviderConfigs.provider });
        if (updated.length === 0) {
          throw new ConflictException(
            'The AI configuration changed during the connection test. Test the connection again.',
          );
        }

        await this.audit.record({
          actor: admin,
          action: 'platform.ai.connection_tested',
          resourceType: 'ai_provider_config',
          resourceId: testedProvider,
          ipAddress,
          metadata: {
            provider: testedProvider,
            model: testedModel,
            success: true,
            durationMs,
          },
        });

        return {
          success: true,
          code: null,
          message:
            result.message ||
            `${provider.displayName} connection succeeded with model ${testedModel}.`,
          provider: testedProvider,
          model: testedModel,
          httpStatus: result.httpStatus,
          durationMs,
          failedStage: null,
          lastTestedAt: now.toISOString(),
          lastConnectedAt: now.toISOString(),
        };
      }

      const code = result.errorCode ?? 'unknown';
      const message = result.message;

      const failedUpdate = await this.db
        .update(aiProviderConfigs)
        .set({
          enabled: false,
          connectionStatus: 'failed',
          connectionError: message,
          lastTestErrorCode: code,
          lastTestDurationMs: durationMs,
          lastTestedAt: now,
          updatedByUserId: admin.userId,
          updatedAt: now,
        })
        .where(stillCurrent())
        .returning({ provider: aiProviderConfigs.provider });
      if (failedUpdate.length === 0) {
        throw new ConflictException(
          'The AI configuration changed during the connection test. Test the connection again.',
        );
      }

      await this.audit.record({
        actor: admin,
        action: 'platform.ai.connection_tested',
        resourceType: 'ai_provider_config',
        resourceId: testedProvider,
        ipAddress,
        metadata: {
          provider: testedProvider,
          model: testedModel,
          success: false,
          errorCode: code,
          httpStatus: result.httpStatus,
          failedStage: result.failedStage,
          durationMs,
        },
      });

      return {
        success: false,
        code,
        message,
        provider: testedProvider,
        model: testedModel,
        httpStatus: result.httpStatus,
        durationMs,
        failedStage: result.failedStage,
        lastTestedAt: now.toISOString(),
        lastConnectedAt: existing.lastConnectedAt?.toISOString() ?? null,
      };
    } finally {
      this.testsInFlight.delete(testedProvider);
    }
  }

  async listModels(): Promise<{
    provider: AiProviderId;
    configuredModel: string;
    models: AiModelInfo[];
  }> {
    const existing = await this.getRow(DEFAULT_PROVIDER);
    if (!existing?.apiKeyEncrypted) {
      throw new BadRequestException(
        'Save a Gemini API key before loading models.',
      );
    }
    const apiKey = this.decryptStoredKey(existing.apiKeyEncrypted);
    const provider = this.providers.get(existing.provider);
    try {
      const models = await provider.listModels(apiKey);
      return {
        provider: existing.provider,
        configuredModel: existing.model,
        models,
      };
    } catch (error) {
      if (error instanceof AiProviderError) {
        throw new BadGatewayException(error.message);
      }
      throw new BadGatewayException('Could not load Gemini models.');
    }
  }

  private assertReadyForGeneration(row: ConfigRow | null): ConfigRow & {
    apiKeyEncrypted: string;
  } {
    if (!row?.apiKeyEncrypted) {
      throw new ServiceUnavailableException(
        'AI provider credentials are not configured.',
      );
    }
    if (!row.enabled) {
      throw new ServiceUnavailableException(
        'AI is disabled. Enable it in Admin settings before generating.',
      );
    }
    if (row.connectionStatus !== 'success' || !row.lastConnectedAt) {
      throw new ServiceUnavailableException(
        'AI connection has not been tested successfully. Test the connection in Admin settings before generating.',
      );
    }
    return row as ConfigRow & { apiKeyEncrypted: string };
  }

  /**
   * Internal service-level generation for the future central AI orchestrator.
   * It uses the saved provider configuration and the configured model.
   */
  async generateText(
    request: Omit<AiGenerationRequest, 'model'>,
  ): Promise<AiGenerationResult> {
    const row = this.assertReadyForGeneration(
      await this.getRow(DEFAULT_PROVIDER),
    );
    const apiKey = this.decryptStoredKey(row.apiKeyEncrypted);
    const provider = this.providers.get(row.provider);
    return provider.generateText(apiKey, {
      ...request,
      model: row.model,
    });
  }

  async generateWithTools(
    request: Omit<AiGenerationRequest, 'model'>,
  ): Promise<AiGenerationResult> {
    const row = this.assertReadyForGeneration(
      await this.getRow(DEFAULT_PROVIDER),
    );
    const apiKey = this.decryptStoredKey(row.apiKeyEncrypted);
    const provider = this.providers.get(row.provider);
    return provider.generateWithTools(apiKey, {
      ...request,
      model: row.model,
    });
  }
}
