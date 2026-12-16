import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AdminContext, AiConnectionStatus, AiProviderId } from '@aiem/types';
import { decryptSecret, encryptSecret } from '@aiem/auth/credentials';
import {
  aiProviderConfigs,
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
  connectionStatus: AiConnectionStatus;
  connectionError: string | null;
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
  lastTestedAt: string;
  lastConnectedAt: string | null;
}

@Injectable()
export class AiService {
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
        connectionStatus: aiProviderConfigs.connectionStatus,
        connectionError: aiProviderConfigs.connectionError,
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
    const nextEnabled = input.enabled ?? existing?.enabled ?? false;

    if (nextEnabled && !existing?.apiKeyEncrypted) {
      throw new BadRequestException(
        'Save a Gemini API key before enabling AI.',
      );
    }

    const configChanged =
      nextModel !== currentModel ||
      (existing !== null && providerId !== existing.provider);
    const now = new Date();

    const resetFields = configChanged
      ? {
          connectionStatus: 'untested' as const,
          connectionError: null,
          lastTestedAt: null,
          lastConnectedAt: null,
        }
      : {};

    await this.db
      .insert(aiProviderConfigs)
      .values({
        provider: providerId,
        model: nextModel,
        enabled: nextEnabled,
        updatedByUserId: admin.userId,
        createdAt: now,
        updatedAt: now,
        ...resetFields,
      })
      .onConflictDoUpdate({
        target: aiProviderConfigs.provider,
        set: {
          model: nextModel,
          enabled: nextEnabled,
          updatedByUserId: admin.userId,
          updatedAt: now,
          ...resetFields,
        },
      });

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
    const enabled = existing?.enabled ?? false;
    const replaced = Boolean(existing?.apiKeyEncrypted);

    const resetFields = {
      connectionStatus: 'untested' as const,
      connectionError: null,
      lastTestedAt: null,
      lastConnectedAt: null,
    };

    await this.db
      .insert(aiProviderConfigs)
      .values({
        provider: DEFAULT_PROVIDER,
        model,
        enabled,
        apiKeyEncrypted: encrypted,
        apiKeyUpdatedAt: now,
        updatedByUserId: admin.userId,
        createdAt: now,
        updatedAt: now,
        ...resetFields,
      })
      .onConflictDoUpdate({
        target: aiProviderConfigs.provider,
        set: {
          apiKeyEncrypted: encrypted,
          apiKeyUpdatedAt: now,
          updatedByUserId: admin.userId,
          updatedAt: now,
          ...resetFields,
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
    await this.db
      .update(aiProviderConfigs)
      .set({
        apiKeyEncrypted: null,
        apiKeyUpdatedAt: null,
        enabled: false,
        connectionStatus: 'untested',
        connectionError: null,
        lastTestedAt: null,
        lastConnectedAt: null,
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

    const apiKey = this.decryptStoredKey(existing.apiKeyEncrypted);
    const provider = this.providers.get(existing.provider);
    const model = existing.model;
    const now = new Date();

    try {
      await provider.testConnection(apiKey, model);
      await this.db
        .update(aiProviderConfigs)
        .set({
          connectionStatus: 'success',
          connectionError: null,
          lastTestedAt: now,
          lastConnectedAt: now,
          updatedByUserId: admin.userId,
          updatedAt: now,
        })
        .where(eq(aiProviderConfigs.provider, existing.provider));

      await this.audit.record({
        actor: admin,
        action: 'platform.ai.connection_tested',
        resourceType: 'ai_provider_config',
        resourceId: existing.provider,
        ipAddress,
        metadata: {
          provider: existing.provider,
          model,
          success: true,
        },
      });

      return {
        success: true,
        code: null,
        message: `${provider.displayName} connection succeeded with model ${model}.`,
        provider: existing.provider,
        model,
        lastTestedAt: now.toISOString(),
        lastConnectedAt: now.toISOString(),
      };
    } catch (error) {
      const providerError =
        error instanceof AiProviderError ? error : null;
      const code = providerError?.code ?? 'unknown';
      const message =
        providerError?.message ?? 'Connection test failed. Try again.';

      await this.db
        .update(aiProviderConfigs)
        .set({
          connectionStatus: 'failed',
          connectionError: message,
          lastTestedAt: now,
          updatedByUserId: admin.userId,
          updatedAt: now,
        })
        .where(eq(aiProviderConfigs.provider, existing.provider));

      await this.audit.record({
        actor: admin,
        action: 'platform.ai.connection_tested',
        resourceType: 'ai_provider_config',
        resourceId: existing.provider,
        ipAddress,
        metadata: {
          provider: existing.provider,
          model,
          success: false,
          errorCode: code,
        },
      });

      return {
        success: false,
        code,
        message,
        provider: existing.provider,
        model,
        lastTestedAt: now.toISOString(),
        lastConnectedAt:
          existing.lastConnectedAt?.toISOString() ?? null,
      };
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

  /**
   * Internal service-level generation for the future central AI orchestrator.
   * It uses the saved provider configuration and the configured model.
   */
  async generateText(
    request: Omit<AiGenerationRequest, 'model'>,
  ): Promise<AiGenerationResult> {
    const existing = await this.getRow(DEFAULT_PROVIDER);
    if (!existing?.apiKeyEncrypted) {
      throw new ServiceUnavailableException(
        'AI provider credentials are not configured.',
      );
    }
    if (!existing.enabled) {
      throw new ServiceUnavailableException(
        'AI is disabled. Enable it in Admin settings before generating.',
      );
    }
    const apiKey = this.decryptStoredKey(existing.apiKeyEncrypted);
    const provider = this.providers.get(existing.provider);
    return provider.generateText(apiKey, {
      ...request,
      model: existing.model,
    });
  }

  async generateWithTools(
    request: Omit<AiGenerationRequest, 'model'>,
  ): Promise<AiGenerationResult> {
    const existing = await this.getRow(DEFAULT_PROVIDER);
    if (!existing?.apiKeyEncrypted) {
      throw new ServiceUnavailableException(
        'AI provider credentials are not configured.',
      );
    }
    if (!existing.enabled) {
      throw new ServiceUnavailableException(
        'AI is disabled. Enable it in Admin settings before generating.',
      );
    }
    const apiKey = this.decryptStoredKey(existing.apiKeyEncrypted);
    const provider = this.providers.get(existing.provider);
    return provider.generateWithTools(apiKey, {
      ...request,
      model: existing.model,
    });
  }
}
