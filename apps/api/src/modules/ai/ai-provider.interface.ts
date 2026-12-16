import type { AiProviderId } from '@aiem/types';

export type AiProviderErrorCode =
  | 'invalid_api_key'
  | 'unsupported_model'
  | 'rate_limited'
  | 'quota_exhausted'
  | 'network_error'
  | 'provider_unavailable'
  | 'invalid_request'
  | 'invalid_response'
  | 'not_configured'
  | 'unknown';

/**
 * Safe provider error. The message is always a fixed, client-safe string.
 * Raw provider responses are never attached or logged.
 */
export class AiProviderError extends Error {
  readonly code: AiProviderErrorCode;
  readonly status?: number;

  constructor(code: AiProviderErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'AiProviderError';
    this.code = code;
    this.status = status;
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
}

export interface AiConnectionTestResult {
  ok: true;
  model: string;
  usage: AiUsageMetadata;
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
}
