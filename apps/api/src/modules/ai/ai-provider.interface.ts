export type AiProviderId = 'gemini';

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
  | 'tool_only_response'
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
    statusOrRetryAfter?: number,
    retryAfterMs?: number,
  ) {
    super(message);
    this.code = code;
    if (statusOrRetryAfter !== undefined) {
      this.status = statusOrRetryAfter;
      this.retryAfterMs = retryAfterMs;
    }
    this.name = 'AiProviderError';
  }
}

export interface AiConnectionTestResult {
  ok: boolean;
  provider: string;
  model: string;
  errorCode: AiProviderErrorCode | null;
  httpStatus: number | null;
  message: string;
  failedStage: 'model_access' | 'generation' | null;
  usage: AiUsageMetadata | null;
  durationMs: number;
  testedAt: string;
}

export type AiConnectionTestStage = 'model_access' | 'generation';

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

export interface AiModelInfo {
  id: string;
  displayName: string;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
}

export interface AiProviderCapabilities {
  textGeneration: boolean;
  toolCalling: boolean;
  modelListing: boolean;
}

export interface AiProviderMetadata {
  id: string;
  displayName: string;
  capabilities: AiProviderCapabilities;
}

export interface AiProvider {
  readonly id: string;
  readonly displayName: string;
  readonly capabilities: AiProviderCapabilities;

  listModels(apiKey: string): Promise<AiModelInfo[]>;
  validateModel(apiKey: string, model: string): Promise<AiModelInfo>;
  testConnection(apiKey: string, model: string): Promise<AiConnectionTestResult>;
  generateText(apiKey: string, request: AiGenerationRequest): Promise<AiGenerationResult>;
  generateWithTools(apiKey: string, request: AiGenerationRequest): Promise<AiGenerationResult>;
  generateWithHistory(
    apiKey: string,
    request: AiGenerationRequest,
    history: AiMessage[],
  ): Promise<AiGenerationResult>;
}

export interface AiMessage {
  role: AiMessageRole;
  content: AiMessageContent[];
}

export interface AiMessageContent {
  kind: 'text' | 'toolCall' | 'toolResult';
  text?: string;
  toolName?: string;
  toolCallId?: string;
  args?: Record<string, unknown>;
  result?: unknown;
}

export type AiMessageRole = 'system' | 'user' | 'model' | 'function' | 'tool';
