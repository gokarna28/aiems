import type {
  AiConnectionStatus,
  AiMessage,
  AiMessageContent,
  AiProviderId,
} from '@aiem/types';

export type { AiMessage, AiMessageContent };
export type AiProviderErrorCode =
  | 'invalid_api_key'
  | 'permission_denied'
  | 'model_not_found'
  | 'invalid_request'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'provider_unavailable'
  | 'network_error'
  | 'dns_error'
  | 'tls_error'
  | 'connection_timeout'
  | 'response_timeout'
  | 'invalid_response'
  | 'safety_blocked'
  | 'not_configured'
  | 'unknown';

export class AiProviderError extends Error {
  readonly code: AiProviderErrorCode;
  readonly status?: number;
  readonly causeCode?: string;
  readonly retryAfterMs?: number;

  constructor(
    code: AiProviderErrorCode,
    message: string,
    status?: number,
    options?: { causeCode?: string; retryAfterMs?: number },
  ) {
    super(message);
    this.name = 'AiProviderError';
    this.code = code;
    this.status = status;
    this.causeCode = options?.causeCode;
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export interface AiProviderCapabilities {
  textGeneration: boolean;
  toolCalling: boolean;
  structuredOutput: boolean;
  modelListing: boolean;
}

export interface AiProviderMetadata {
  id: AiProviderId;
  displayName: string;
  capabilities: AiProviderCapabilities;
}

export interface AiModelInfo {
  id: string;
  displayName: string;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
}

export interface AiUsageMetadata {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cachedTokens: number | null;
  thinkingTokens: number | null;
}

export interface AiToolDeclaration {
  name: string;
  description: string;
  parametersJsonSchema?: Record<string, unknown>;
}

export interface AiToolCall {
  name: string;
  args: Record<string, unknown>;
  id?: string;
}

export interface AiGenerationRequest {
  model: string;
  prompt: string;
  systemInstruction?: string;
  maxOutputTokens?: number;
  temperature?: number;
  responseJsonSchema?: Record<string, unknown>;
  tools?: AiToolDeclaration[];
}

export interface AiGenerationResult {
  text: string;
  model: string;
  finishReason: string | null;
  toolCalls: AiToolCall[];
  usage: AiUsageMetadata;
  durationMs: number;
}

export type AiConnectionTestStage = 'model_access' | 'generation';

export interface AiConnectionTestResult {
  ok: boolean;
  provider: AiProviderId;
  model: string;
  errorCode: AiProviderErrorCode | null;
  httpStatus: number | null;
  message: string;
  failedStage: AiConnectionTestStage | null;
  usage: AiUsageMetadata | null;
  durationMs: number;
  testedAt: string;
}

/**
 * Provider abstraction used by the central AI orchestrator.
 * Providers must never access the database or tenant data directly.
 */
export interface AiProvider {
  readonly id: AiProviderId;
  readonly displayName: string;
  readonly capabilities: AiProviderCapabilities;

  listModels(apiKey: string): Promise<AiModelInfo[]>;

  validateModel(apiKey: string, model: string): Promise<AiModelInfo>;

  testConnection(apiKey: string, model: string): Promise<AiConnectionTestResult>;

  generateText(
    apiKey: string,
    request: AiGenerationRequest,
  ): Promise<AiGenerationResult>;

  generateWithTools(
    apiKey: string,
    request: AiGenerationRequest,
  ): Promise<AiGenerationResult>;

  generateWithHistory(
    apiKey: string,
    request: AiGenerationRequest,
    history: AiMessage[],
  ): Promise<AiGenerationResult>;
}
