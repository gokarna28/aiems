import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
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
  type AiMessage,
  type AiModelInfo,
  type AiProvider,
  type AiProviderErrorCode,
  type AiProviderMetadata,
} from './ai-provider.interface';
import { AiProviderFactory } from './ai-provider.factory';
import {
  ControlledToolRegistry,
  wrapUntrustedToolResult,
  type AgentToolContext,
} from '@aiem/ai-tools';
import { DEFAULT_GEMINI_MODEL } from './providers/gemini.provider';
import { z } from 'zod';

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

export interface AiToolRunEvent {
  toolName: string;
  arguments: Record<string, unknown>;
  result: unknown;
  ok: boolean;
  errorCode?: string;
  durationMs: number;
  round: number;
}

export interface AiTurnOptions {
  history?: AiMessage[];
  toolContext?: AgentToolContext;
  registry?: ControlledToolRegistry;
  maxRounds?: number;
  onToolResult?: (event: AiToolRunEvent) => void | Promise<void>;
}

export const SAFE_AI_PROVIDER_MESSAGES: Record<AiProviderErrorCode, string> = {
  invalid_api_key: 'The AI provider rejected its credentials.',
  permission_denied: 'The AI provider denied access.',
  model_not_found: 'The configured AI model is not available.',
  invalid_request: 'The AI provider rejected the request.',
  rate_limited: 'The AI provider rate limit was reached. Try again later.',
  quota_exceeded: 'The AI provider quota is exhausted.',
  provider_unavailable: 'The AI provider is temporarily unavailable.',
  network_error: 'The AI provider could not be reached.',
  dns_error: 'The AI provider host could not be resolved.',
  tls_error: 'A secure connection to the AI provider failed.',
  connection_timeout: 'The AI provider connection timed out.',
  response_timeout: 'The AI provider did not respond in time.',
  invalid_response: 'The AI provider returned an invalid response.',
  safety_blocked: 'The AI provider blocked the response for safety reasons.',
  tool_only_response: 'The AI provider returned no usable response.',
  not_configured: 'AI provider credentials are not configured.',
  unknown: 'The AI provider request failed.',
};

export function mapAiProviderError(error: unknown): HttpException {
  if (error instanceof HttpException) return error;
  const code: AiProviderErrorCode =
    error instanceof AiProviderError ? error.code : 'unknown';
  const message = SAFE_AI_PROVIDER_MESSAGES[code];
  if (code === 'not_configured') {
    return new ServiceUnavailableException({ code, message });
  }
  return new BadGatewayException({ code, message });
}

export function extractZodJsonSchema<T>(schema: z.ZodSchema<T>): Record<string, unknown> | undefined {
  const result = toJsonSchemaNode(schema);
  if (!result || !result.type) {
    return undefined;
  }
  return result;
}

function toJsonSchemaNode(node: unknown): Record<string, unknown> | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const zodSchema = node as z.ZodSchema;

  const definition = zodSchema?._def;
  if (definition && typeof definition === 'object') {
    if ('type' in definition) {
      const type = definition.type as string;

      if (type === 'string' || type === 'nan') {
        const out: Record<string, unknown> = { type: 'string' };

        if (typeof definition === 'object' && 'checks' in definition && Array.isArray((definition as { checks?: unknown }).checks)) {
          for (const check of (definition as { checks: Array<unknown> }).checks) {
            if (typeof check === 'object' && check !== null && 'kind' in check && 'value' in check) {
              const kind = (check as { kind?: unknown }).kind as string | undefined;
              const value = (check as { value?: unknown }).value;
              if (kind === 'min' && typeof value === 'number') out.minLength = value;
              if (kind === 'max' && typeof value === 'number') out.maxLength = value;
              if (kind === 'email') out.format = 'email';
              if (kind === 'url') out.format = 'uri';
              if (kind === 'uuid') out.format = 'uuid';
              if (kind === 'cuid') out.format = 'cuid';
              if (kind === 'datetime') out.format = 'date-time';
              if (kind === 'date') out.format = 'date';
              if (kind === 'time') out.format = 'time';
            }
          }
        }

        if ('regex' in definition) {
          const regex = definition.regex;
          if (regex instanceof RegExp && regex.source) {
            out.pattern = regex.source;
            if (regex.flags && regex.flags.includes('i')) {
              out.flags = 'i';
            }
          }
        }
        return out;
      }

      if (type === 'number' || type === 'float' || type === 'double') {
        const out: Record<string, unknown> = { type: 'number' };
        if ('min' in definition && typeof definition.min === 'number') {
          out.minimum = definition.min;
        }
        if ('max' in definition && typeof definition.max === 'number') {
          out.maximum = definition.max;
        }
        return out;
      }

      if (type === 'boolean') {
        return { type: 'boolean' };
      }

      if (type === 'date') {
        return { type: 'string', format: 'date-time' };
      }

      if (type === 'enum') {
        const def = definition as Record<string, unknown>;
        const values = Array.isArray(def.values)
          ? def.values.filter((value: unknown): value is string => typeof value === 'string')
          : [];
        if (values.length > 0) {
          return { type: 'string', enum: values };
        }
      }

      if (type === 'array') {
        const def = definition as Record<string, unknown>;
        const elementDefinition: unknown =
          typeof def.element === 'function'
            ? (def.element as unknown as { _def?: unknown })._def
            : def.element;
        const elementDef = elementDefinition && typeof elementDefinition === 'object' ? elementDefinition : undefined;
        if (elementDef && 'type' in elementDef) {
          const itemSchema = toJsonSchemaNode(elementDef);
          if (itemSchema) {
            return { type: 'array', items: itemSchema };
          }
          if ('typeName' in elementDef && typeof elementDef.typeName === 'string') {
            const typedElement = elementDef as Record<string, unknown>;
            if (typedElement.typeName === 'ZodString' && Array.isArray(typedElement.checks)) {
              const out: Record<string, unknown> = { type: 'string' };
              for (const check of typedElement.checks) {
                if (typeof check === 'object' && check !== null && 'kind' in check && 'value' in check) {
                  const kind = (check as { kind?: unknown }).kind as string | undefined;
                  const value = (check as { value?: unknown }).value;
                  if (kind === 'min' && typeof value === 'number') out.minLength = value;
                  if (kind === 'max' && typeof value === 'number') out.maxLength = value;
                }
              }
              if (Object.keys(out).length > 1 || out.type) {
                return { type: 'array', items: out };
              }
            }
          }
        }
      }

      if ('schema' in definition) {
        return toJsonSchemaNode((definition as unknown as { schema?: unknown }).schema);
      }

      if (typeof definition === 'object' && 'typeName' in definition) {
        const typeName = (definition as unknown as { typeName?: string }).typeName;

        if (typeName === 'intersection') {
          const def = definition as Record<string, unknown>;
          const all: Array<Record<string, unknown>> = [];
          if (Array.isArray(def.branches)) {
            for (const branch of def.branches as Array<unknown>) {
              const branchDef =
                typeof branch === 'function' ? (branch as unknown as { _def?: unknown })._def : branch;
              if (branchDef && typeof branchDef === 'object' && 'typeName' in branchDef) {
                const branchSchema = toJsonSchemaNode(branchDef as Record<string, unknown>);
                if (branchSchema) all.push(branchSchema);
              }
            }
          }
          if (all.length === 1) return all[0];
          if (all.length > 1) {
            const merged: Record<string, unknown> = { type: 'object', properties: {} };
            const required: string[] = [];
            for (const schema of all) {
              if (schema.type === 'object' && typeof schema.properties === 'object' && !Array.isArray(schema.properties)) {
                for (const key of Object.keys(schema.properties as Record<string, unknown>)) {
                  (merged.properties as Record<string, unknown>)[key] = (schema.properties as Record<string, unknown>)[key];
                }
              }
              if (Array.isArray(schema.required)) {
                for (const key of schema.required as string[]) {
                  if (!required.includes(key)) required.push(key);
                }
              }
            }
            merged.required = required.length > 0 ? required : undefined;
            merged.properties = Object.keys(merged.properties as Record<string, unknown>).length > 0
              ? merged.properties
              : undefined;
            return merged;
          }
        }

        if (typeName === 'optional') {
          const def = definition as Record<string, unknown>;
          const inner: unknown =
            typeof def.innerType === 'function'
              ? (def.innerType as unknown as { _def?: unknown })._def
              : def.innerType;
          const innerDef = inner && typeof inner === 'object' ? inner : undefined;
          if (innerDef) {
            return toJsonSchemaNode(innerDef);
          }
        }

        if (typeName === 'nullable') {
          const def = definition as Record<string, unknown>;
          const inner: unknown =
            typeof def.innerType === 'function'
              ? (def.innerType as unknown as { _def?: unknown })._def
              : def.innerType;
          const innerDef = inner && typeof inner === 'object' ? inner : undefined;
          if (innerDef) {
            const schema = toJsonSchemaNode(innerDef);
            if (schema) {
              schema.nullable = true;
              return schema;
            }
          }
        }

        if (typeName === 'object') {
          const def = definition as Record<string, unknown>;
          const defDef = (def.shape as unknown as { _def?: unknown })._def;
          const shape: unknown =
            typeof def.shape === 'function' && defDef && typeof defDef === 'object' && 'shape' in defDef
              ? (defDef as { shape?: () => Record<string, unknown> }).shape?.() ?? {}
              : def.shape ?? {};
          const entries = Array.isArray(shape) ? shape : [];
          const propertyMap: Record<string, unknown> = {};
          const required: string[] = [];
          for (const entry of entries) {
            const typedEntry = entry && typeof entry === 'object' ? entry : undefined;
            if (!typedEntry) continue;
            const key =
              typeof typedEntry.key === 'string' ? typedEntry.key
                : typedEntry.key && typeof typedEntry.key === 'symbol' ? String(typedEntry.key)
                : undefined;
            if (!key) continue;
            const entrySchema: unknown =
              typeof typedEntry.schema === 'function' ? (typedEntry.schema as unknown as { _def?: unknown })._def : typedEntry.schema;
            const schema = toJsonSchemaNode(entrySchema);
            if (schema) propertyMap[key] = schema;
            if (typedEntry.required) required.push(key);
          }
          const out: Record<string, unknown> = { type: 'object' };
          if (Object.keys(propertyMap).length > 0) {
            out.properties = propertyMap;
          }
          if (required.length > 0) {
            out.required = required;
          }
          return out;
        }

        if (typeName === 'record') {
          const def = definition as Record<string, unknown>;
          const valueSchema: unknown = def.valueType;
          const valueDef: unknown =
            typeof valueSchema === 'function' ? (valueSchema as unknown as { _def?: unknown })._def : valueSchema;
          const schema = toJsonSchemaNode(valueDef);
          if (schema) return { type: 'object', additionalProperties: schema };
        }
      }
    }
  }

  return undefined;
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

  async generateText(
    request: Omit<AiGenerationRequest, 'model'>,
  ): Promise<AiGenerationResult> {
    return this.runTurn({ ...request, tools: undefined });
  }

  async generateStructured<T>(
    schema: z.ZodSchema<T>,
    request: Omit<AiGenerationRequest, 'model' | 'responseJsonSchema'>,
  ): Promise<T> {
    const row = this.assertReadyForGeneration(
      await this.getRow(DEFAULT_PROVIDER),
    );
    const apiKey = this.decryptStoredKey(row.apiKeyEncrypted);
    const provider = this.providers.get(row.provider);
    const jsonSchema = extractZodJsonSchema(schema);
    const result = await provider.generate(apiKey, {
      ...request,
      model: row.model,
      responseJsonSchema: jsonSchema,
    });
    if (!result.text.trim()) {
      throw new AiProviderError(
        'invalid_response',
        'Structured generation returned empty output.',
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.text);
    } catch {
      throw new AiProviderError(
        'invalid_response',
        'Structured generation returned invalid JSON.',
      );
    }
    const validation = schema.safeParse(parsed);
    if (!validation.success) {
      const issues = validation.error.issues.map((issue) => issue.message).join('; ');
      throw new AiProviderError(
        'invalid_request',
        `Structured generation output failed validation: ${issues}.`,
      );
    }
    return validation.data;
  }

  /**
   * The only tool-enabled turn path. It handles provider selection, tool
   * rounds through the unified registry, history assembly, and safe error
   * mapping. No HTTP controller exposes this path in Phase 1.
   */
  async runTurn(
    request: Omit<AiGenerationRequest, 'model'>,
    options: AiTurnOptions = {},
  ): Promise<AiGenerationResult> {
    const row = this.assertReadyForGeneration(
      await this.getRow(DEFAULT_PROVIDER),
    );
    const apiKey = this.decryptStoredKey(row.apiKeyEncrypted);
    const provider = this.providers.get(row.provider);
    const model = row.model;
    const toolDeclarations = request.tools ?? [];
    const declared = new Map(toolDeclarations.map((tool) => [tool.name, tool]));
    const maxRounds = Math.max(1, Math.min(options.maxRounds ?? 5, 10));
    let currentRequest: AiGenerationRequest = { ...request, model };
    let nextHistory: AiMessage[] | undefined =
      options.history && options.history.length > 0
        ? [...options.history]
        : undefined;

    try {
      for (let round = 0; round < maxRounds; round += 1) {
        const generation = await provider.generate(
          apiKey,
          currentRequest,
          nextHistory ?? null,
        );

        if (generation.toolCalls.length === 0) {
          return generation;
        }

        const modelContent: AiMessage['content'] = [];
        const functionContent: AiMessage['content'] = [];

        for (let index = 0; index < generation.toolCalls.length; index += 1) {
          const call = generation.toolCalls[index]!;
          const toolCallId =
            call.id ?? `tool-call-${round + 1}-${index + 1}-${call.name}`;
          modelContent.push({
            kind: 'toolCall',
            toolName: call.name,
            args: call.args,
            toolCallId,
          });

          const startedAt = Date.now();
          let execution: Awaited<ReturnType<ControlledToolRegistry['run']>>;
          if (!declared.has(call.name)) {
            execution = {
              ok: false,
              error: {
                code: 'undeclared_tool',
                message: 'Tool is not available.',
              },
            };
          } else if (!options.registry || !options.toolContext) {
            execution = {
              ok: false,
              error: {
                code: 'missing_context',
                message: 'Tool execution context is not available.',
              },
            };
          } else {
            execution = await options.registry.run(
              call.name,
              options.toolContext,
              call.args,
            );
          }
          const durationMs = Math.max(0, Date.now() - startedAt);

          const resultValue = execution.ok
            ? execution.output
            : { error: execution.error };
          functionContent.push({
            kind: 'toolResult',
            toolName: call.name,
            toolCallId,
            result: wrapUntrustedToolResult(resultValue) as Record<
              string,
              unknown
            >,
          });

          if (options.onToolResult) {
            await options.onToolResult({
              toolName: call.name,
              arguments: call.args,
              result: resultValue,
              ok: execution.ok,
              errorCode: execution.ok ? undefined : execution.error.code,
              durationMs,
              round: round + 1,
            });
          }
        }

        const modelMessage: AiMessage = {
          role: 'model',
          content: modelContent,
        };
        const functionMessage: AiMessage = {
          role: 'function',
          content: functionContent,
        };
        nextHistory = [...(nextHistory ?? []), modelMessage, functionMessage];
        currentRequest = { ...currentRequest, prompt: '' };
      }

      throw new BadGatewayException({
        code: 'tool_round_limit_exceeded',
        message: 'The tool call limit was reached.',
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw mapAiProviderError(error);
    }
  }
}
