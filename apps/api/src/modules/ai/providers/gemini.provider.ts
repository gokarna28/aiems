import {
  AiProviderError,
  type AiConnectionTestResult,
  type AiConnectionTestStage,
  type AiGenerationRequest,
  type AiGenerationResult,
  type AiModelInfo,
  type AiProvider,
  type AiProviderCapabilities,
  type AiProviderErrorCode,
  type AiToolCall,
  type AiUsageMetadata,
} from '../ai-provider.interface';
import type { AiMessage, AiMessageContent } from '@aiem/types';

export const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_CONNECT_TIMEOUT_MS = 10_000;
export const GEMINI_RESPONSE_TIMEOUT_MS = 15_000;
export const GEMINI_MAX_RETRIES = 2;
export const GEMINI_RETRY_BASE_DELAY_MS = 300;
export const GEMINI_MAX_RETRY_AFTER_MS = 5_000;
export const GEMINI_CONNECTION_TEST_MAX_OUTPUT_TOKENS = 512;
export const GEMINI_CONNECTION_TEST_PROMPT = 'Reply with the single word OK.';

/**
 * Verified against the Gemini API docs (December 2026).
 * The default can be overridden with GEMINI_DEFAULT_MODEL, and the admin UI can
 * replace it without a code change.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

const SAFE_MESSAGES: Record<AiProviderErrorCode, string> = {
  invalid_api_key:
    'Gemini rejected the API key. Check that the key is valid and active.',
  permission_denied:
    'Gemini denied access for this API key or project. Check key restrictions and API access.',
  model_not_found:
    'The selected model is not available for content generation with this API key.',
  invalid_request: 'Gemini rejected the request.',
  rate_limited: 'Gemini rate limit reached. Wait a moment and try again.',
  quota_exceeded:
    'Gemini quota is exhausted. Check the Google AI project billing and quotas.',
  provider_unavailable: 'Gemini is temporarily unavailable. Try again later.',
  network_error:
    'Could not reach Gemini. Check the server network connection and try again.',
  dns_error:
    'Could not resolve the Gemini host name. Check DNS on the API server and try again.',
  tls_error:
    'Could not establish a secure TLS connection to Gemini. Check server certificates and network rules.',
  connection_timeout:
    'The connection to Gemini timed out. Check network access and try again.',
  response_timeout:
    'Gemini did not send a complete response in time. Try again later.',
  invalid_response: 'Gemini returned an unexpected response.',
  safety_blocked: 'Gemini blocked the response for safety reasons.',
  not_configured: 'Gemini credentials are not configured.',
  unknown: 'Gemini request failed.',
};

const RETRYABLE_CODES: ReadonlySet<AiProviderErrorCode> = new Set([
  'rate_limited',
  'provider_unavailable',
  'network_error',
  'connection_timeout',
  'response_timeout',
]);

const BLOCKED_FINISH_REASONS = new Set([
  'SAFETY',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'RECITATION',
]);

const DNS_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'EAI_FAIL']);
const CONNECTION_TIMEOUT_CODES = new Set([
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
]);
const RESPONSE_TIMEOUT_CODES = new Set(['UND_ERR_BODY_TIMEOUT']);
const NETWORK_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENETDOWN',
  'ECONNABORTED',
]);
const TLS_ERROR_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_UNTRUSTED',
  'CERT_REJECTED',
]);

export interface GeminiProviderOptions {
  connectTimeoutMs?: number;
  responseTimeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  maxRetryAfterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

export function normalizeGeminiModelId(model: string): string {
  const trimmed = model.trim();
  return trimmed.startsWith('models/') ? trimmed.slice('models/'.length) : trimmed;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) {
    return Math.max(0, date - now);
  }
  return undefined;
}

function classifyFetchError(
  error: unknown,
  timedOut: 'connect' | 'response' | null,
): AiProviderError {
  if (timedOut === 'response') {
    return new AiProviderError(
      'response_timeout',
      SAFE_MESSAGES.response_timeout,
    );
  }
  if (timedOut === 'connect') {
    return new AiProviderError(
      'connection_timeout',
      SAFE_MESSAGES.connection_timeout,
    );
  }

  const codes: string[] = [];
  const names: string[] = [];
  const seen = new Set<unknown>();
  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > 5 || seen.has(node)) return;
    seen.add(node);
    const obj = node as Record<string, unknown>;
    if (typeof obj.name === 'string') names.push(obj.name);
    if (typeof obj.code === 'string') codes.push(obj.code);
    if (obj.cause) visit(obj.cause, depth + 1);
    if (Array.isArray(obj.errors)) {
      for (const item of obj.errors) visit(item, depth + 1);
    }
  };
  visit(error, 0);

  for (const code of codes) {
    if (DNS_ERROR_CODES.has(code)) {
      return new AiProviderError('dns_error', SAFE_MESSAGES.dns_error, undefined, {
        causeCode: code,
      });
    }
    if (TLS_ERROR_CODES.has(code) || code.startsWith('ERR_TLS_') || code.startsWith('ERR_SSL_')) {
      return new AiProviderError('tls_error', SAFE_MESSAGES.tls_error, undefined, {
        causeCode: code,
      });
    }
    if (CONNECTION_TIMEOUT_CODES.has(code)) {
      return new AiProviderError(
        'connection_timeout',
        SAFE_MESSAGES.connection_timeout,
        undefined,
        { causeCode: code },
      );
    }
    if (RESPONSE_TIMEOUT_CODES.has(code)) {
      return new AiProviderError(
        'response_timeout',
        SAFE_MESSAGES.response_timeout,
        undefined,
        { causeCode: code },
      );
    }
    if (NETWORK_ERROR_CODES.has(code)) {
      return new AiProviderError('network_error', SAFE_MESSAGES.network_error, undefined, {
        causeCode: code,
      });
    }
  }

  const isTimeoutName = names.some(
    (name) => name === 'TimeoutError' || name === 'AbortError',
  );
  if (isTimeoutName) {
    return new AiProviderError(
      'connection_timeout',
      SAFE_MESSAGES.connection_timeout,
    );
  }

  return new AiProviderError('network_error', SAFE_MESSAGES.network_error);
}

function mapGeminiError(
  status: number,
  body: unknown,
  retryAfterMs?: number,
): AiProviderError {
  const errorBody = asRecord(asRecord(body).error);
  const details = Array.isArray(errorBody.details) ? errorBody.details : [];
  const reasons = details
    .map((item) => asRecord(item).reason)
    .filter((reason): reason is string => typeof reason === 'string');
  const rawText = [
    typeof errorBody.message === 'string' ? errorBody.message : '',
    typeof errorBody.status === 'string' ? errorBody.status : '',
    ...reasons,
  ]
    .join(' ')
    .toLowerCase();
  const options = retryAfterMs !== undefined ? { retryAfterMs } : undefined;

  if (status === 400) {
    if (
      rawText.includes('api key') ||
      rawText.includes('api_key') ||
      reasons.includes('API_KEY_INVALID')
    ) {
      return new AiProviderError(
        'invalid_api_key',
        SAFE_MESSAGES.invalid_api_key,
        status,
      );
    }
    if (rawText.includes('model') && rawText.includes('not found')) {
      return new AiProviderError('model_not_found', SAFE_MESSAGES.model_not_found, status);
    }
    return new AiProviderError('invalid_request', SAFE_MESSAGES.invalid_request, status);
  }
  if (status === 401) {
    return new AiProviderError(
      'invalid_api_key',
      SAFE_MESSAGES.invalid_api_key,
      status,
    );
  }
  if (status === 403) {
    if (
      rawText.includes('api key not valid') ||
      reasons.includes('API_KEY_INVALID')
    ) {
      return new AiProviderError(
        'invalid_api_key',
        SAFE_MESSAGES.invalid_api_key,
        status,
      );
    }
    return new AiProviderError(
      'permission_denied',
      SAFE_MESSAGES.permission_denied,
      status,
    );
  }
  if (status === 404) {
    return new AiProviderError('model_not_found', SAFE_MESSAGES.model_not_found, status);
  }
  if (status === 408) {
    return new AiProviderError(
      'connection_timeout',
      SAFE_MESSAGES.connection_timeout,
      status,
      options,
    );
  }
  if (status === 429) {
    const isQuota =
      rawText.includes('quota') ||
      rawText.includes('billing') ||
      (rawText.includes('resource_exhausted') && !rawText.includes('rate limit'));
    if (isQuota) {
      return new AiProviderError(
        'quota_exceeded',
        SAFE_MESSAGES.quota_exceeded,
        status,
      );
    }
    return new AiProviderError(
      'rate_limited',
      SAFE_MESSAGES.rate_limited,
      status,
      options,
    );
  }
  if (status >= 500) {
    return new AiProviderError(
      'provider_unavailable',
      SAFE_MESSAGES.provider_unavailable,
      status,
      options,
    );
  }
  return new AiProviderError('unknown', SAFE_MESSAGES.unknown, status);
}

function buildGeminiContents(
  request: AiGenerationRequest,
  history: AiMessage[] | null,
): Array<Record<string, unknown>> {
  const contents: Array<Record<string, unknown>> = [];

  if (history) {
    for (const message of history) {
      contents.push(buildGeminiMessage(message));
    }
  }

  contents.push({
    role: 'user',
    parts: [{ text: request.prompt }],
  });

  return contents;
}

function buildGeminiMessage(message: AiMessage): Record<string, unknown> {
  if (message.role === 'model') {
    const parts: Array<Record<string, unknown>> = [];
    for (const content of Array.isArray(message.content) ? message.content : [message.content]) {
      if (content.kind === 'toolCall') {
        const toolCallPart: Record<string, unknown> = {
          functionCall: {
            name: content.toolName,
            args: content.args,
            ...(content.toolCallId ? { id: content.toolCallId } : {}),
          },
        };
        parts.push(toolCallPart);
      }
    }
    if (parts.length === 0) {
      parts.push({ text: '' });
    }
    return { role: 'model', parts };
  }

  if (message.role === 'function') {
    const parts: Array<Record<string, unknown>> = [];
    for (const content of Array.isArray(message.content) ? message.content : [message.content]) {
      if (content.kind === 'toolResult') {
        const result: string | Record<string, unknown> = content.result;
        const resultPart: Record<string, unknown> = {
          functionResponse: {
            name: content.toolName,
            response: typeof result === 'string' ? { result } : result,
          },
        };
        parts.push(resultPart);
      }
    }
    if (parts.length === 0) {
      parts.push({ text: '' });
    }
    return { role: 'function', parts };
  }

  const parts: Array<Record<string, unknown>> = [];
  for (const content of Array.isArray(message.content) ? message.content : [message.content]) {
    if (content.kind === 'text') {
      parts.push({ text: content.text });
    } else if (content.kind === 'toolCall') {
      const toolCallPart: Record<string, unknown> = {
        functionCall: {
          name: content.toolName,
          args: content.args,
          ...(content.toolCallId ? { id: content.toolCallId } : {}),
        },
      };
      parts.push(toolCallPart);
    } else if (content.kind === 'toolResult') {
      const result: string | Record<string, unknown> = content.result;
      const resultPart: Record<string, unknown> = {
        functionResponse: {
          name: content.toolName,
          response: typeof result === 'string' ? { result } : result,
        },
      };
      parts.push(resultPart);
    }
  }

  return { role: message.role, parts };
}

export class GeminiProvider implements AiProvider {
  readonly id = 'gemini' as const;
  readonly displayName = 'Google Gemini';
  readonly capabilities: AiProviderCapabilities = {
    textGeneration: true,
    toolCalling: true,
    structuredOutput: true,
    modelListing: true,
  };

  private readonly connectTimeoutMs: number;
  private readonly responseTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;

  constructor(options: GeminiProviderOptions = {}) {
    this.connectTimeoutMs = options.connectTimeoutMs ?? GEMINI_CONNECT_TIMEOUT_MS;
    this.responseTimeoutMs = options.responseTimeoutMs ?? GEMINI_RESPONSE_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? GEMINI_MAX_RETRIES;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? GEMINI_RETRY_BASE_DELAY_MS;
    this.maxRetryAfterMs = options.maxRetryAfterMs ?? GEMINI_MAX_RETRY_AFTER_MS;
    this.sleep =
      options.sleep ??
      ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
  }

  private async requestJsonOnce(
    path: string,
    apiKey: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
  ): Promise<{ data: Record<string, unknown>; status: number }> {
    const controller = new AbortController();
    let timedOut: 'connect' | 'response' | null = null;
    const connectTimer = setTimeout(() => {
      timedOut = 'connect';
      controller.abort();
    }, this.connectTimeoutMs);

    let response: Response;
    try {
      response = await fetch(`${GEMINI_API_BASE_URL}${path}`, {
        method: init.method,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(connectTimer);
      throw classifyFetchError(error, timedOut);
    }
    clearTimeout(connectTimer);

    let responseBody = '';
    const responseTimer = setTimeout(() => {
      timedOut = 'response';
      controller.abort();
    }, this.responseTimeoutMs);
    try {
      responseBody = await response.text();
    } catch (error) {
      clearTimeout(responseTimer);
      throw classifyFetchError(error, timedOut);
    }
    clearTimeout(responseTimer);

    let parsed: unknown = null;
    if (responseBody) {
      try {
        parsed = JSON.parse(responseBody);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const retryAfterHeader =
        typeof response.headers?.get === 'function'
          ? response.headers.get('retry-after')
          : null;
      const retryAfterMs = parseRetryAfter(retryAfterHeader, this.now());
      throw mapGeminiError(response.status, parsed, retryAfterMs);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AiProviderError(
        'invalid_response',
        SAFE_MESSAGES.invalid_response,
        response.status,
      );
    }
    return { data: parsed as Record<string, unknown>, status: response.status } as const;
  }

  private retryDelayMs(attempt: number, error: AiProviderError): number | null {
    if (error.retryAfterMs !== undefined) {
      if (error.retryAfterMs > this.maxRetryAfterMs) return null;
      return Math.max(0, error.retryAfterMs);
    }
    const base = this.retryBaseDelayMs * 2 ** attempt;
    const jitter = this.random() * this.retryBaseDelayMs;
    return Math.round(base + jitter);
  }

  private async requestJson(
    path: string,
    apiKey: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
  ): Promise<Record<string, unknown>> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const { data } = await this.requestJsonOnce(path, apiKey, init);
        return data;
      } catch (error) {
        const providerError =
          error instanceof AiProviderError
            ? error
            : new AiProviderError('unknown', SAFE_MESSAGES.unknown);
        if (
          attempt >= this.maxRetries ||
          !RETRYABLE_CODES.has(providerError.code)
        ) {
          throw providerError;
        }
        const delay = this.retryDelayMs(attempt, providerError);
        if (delay === null) throw providerError;
        await this.sleep(delay);
      }
    }
  }

  async listModels(apiKey: string): Promise<AiModelInfo[]> {
    const models: AiModelInfo[] = [];
    let pageToken: string | undefined;
    let pages = 0;

    do {
      const params = new URLSearchParams({ pageSize: '1000' });
      if (pageToken) params.set('pageToken', pageToken);
      const data = await this.requestJson(
        `/models?${params.toString()}`,
        apiKey,
        { method: 'GET' },
      );
      const items = Array.isArray(data.models) ? data.models : [];
      for (const item of items) {
        const model = asRecord(item);
        const name = typeof model.name === 'string' ? model.name : '';
        const methods = Array.isArray(model.supportedGenerationMethods)
          ? model.supportedGenerationMethods
          : [];
        if (!name || !methods.includes('generateContent')) continue;
        models.push({
          id: normalizeGeminiModelId(name),
          displayName:
            typeof model.displayName === 'string' && model.displayName
              ? model.displayName
              : normalizeGeminiModelId(name),
          inputTokenLimit: asNumberOrNull(model.inputTokenLimit),
          outputTokenLimit: asNumberOrNull(model.outputTokenLimit),
        });
      }
      pageToken =
        typeof data.nextPageToken === 'string' && data.nextPageToken
          ? data.nextPageToken
          : undefined;
      pages += 1;
    } while (pageToken && pages < 5);

    return models;
  }

  async validateModel(apiKey: string, model: string): Promise<AiModelInfo> {
    const modelId = normalizeGeminiModelId(model);
    if (!modelId) {
      throw new AiProviderError('model_not_found', SAFE_MESSAGES.model_not_found);
    }
    const data = await this.requestJson(
      `/models/${encodeURIComponent(modelId)}`,
      apiKey,
      { method: 'GET' },
    );
    const methods = Array.isArray(data.supportedGenerationMethods)
      ? data.supportedGenerationMethods
      : [];
    if (!methods.includes('generateContent')) {
      throw new AiProviderError('model_not_found', SAFE_MESSAGES.model_not_found);
    }
    return {
      id: modelId,
      displayName:
        typeof data.displayName === 'string' && data.displayName
          ? data.displayName
          : modelId,
      inputTokenLimit: asNumberOrNull(data.inputTokenLimit),
      outputTokenLimit: asNumberOrNull(data.outputTokenLimit),
    };
  }


  private async resolveModelId(apiKey: string, model: string, validate: boolean): Promise<string> {
    const modelId = normalizeGeminiModelId(model);
    if (!modelId) {
      throw new AiProviderError('model_not_found', SAFE_MESSAGES.model_not_found);
    }
    if (validate) {
      const modelInfo = await this.validateModel(apiKey, modelId);
      return modelInfo.id;
    }
    return modelId;
  }

  private parseUsage(data: Record<string, unknown>): AiUsageMetadata {
    const usageRaw = asRecord(data.usageMetadata);
    const inputTokens = asNumberOrNull(usageRaw.promptTokenCount);
    const outputTokens = asNumberOrNull(usageRaw.candidatesTokenCount);
    const totalTokens = asNumberOrNull(usageRaw.totalTokenCount);
    const cachedTokens = asNumberOrNull(usageRaw.cachedContentTokenCount);
    const thinkingTokens = asNumberOrNull(usageRaw.thinkingTokenCount);

    return {
      inputTokens,
      outputTokens,
      totalTokens,
      cachedTokens,
      thinkingTokens,
    };
  }

  private parseGeneration(
    data: Record<string, unknown>,
    modelId: string,
    startedAt: number,
  ): AiGenerationResult {
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    const promptFeedback = asRecord(data.promptFeedback);
    if (candidates.length === 0 || !candidates[0]) {
      if (typeof promptFeedback.blockReason === 'string' && promptFeedback.blockReason) {
        throw new AiProviderError('safety_blocked', SAFE_MESSAGES.safety_blocked);
      }
      throw new AiProviderError('invalid_response', SAFE_MESSAGES.invalid_response);
    }

    const first = asRecord(candidates[0]);
    const finishReason =
      typeof first.finishReason === 'string' ? first.finishReason : null;
    const content = asRecord(first.content);
    const parts = Array.isArray(content.parts) ? content.parts : [];
    let text = '';
    const toolCalls: AiToolCall[] = [];
    for (const rawPart of parts) {
      const part = asRecord(rawPart);
      if (part.thought === true) {
        continue;
      }
      if (typeof part.text === 'string') {
        text += part.text;
      }
      const functionCall = part.functionCall;
      if (functionCall && typeof functionCall === 'object') {
        const call = asRecord(functionCall);
        if (typeof call.name === 'string' && call.name) {
          toolCalls.push({
            name: call.name,
            args: asRecord(call.args),
            ...(typeof call.id === 'string' && call.id ? { id: call.id } : {}),
          });
        }
      }
    }

    if (finishReason && BLOCKED_FINISH_REASONS.has(finishReason)) {
      throw new AiProviderError('safety_blocked', SAFE_MESSAGES.safety_blocked);
    }

    if (!text.trim() && toolCalls.length === 0) {
      throw new AiProviderError('invalid_response', SAFE_MESSAGES.invalid_response);
    }

    const usage = this.parseUsage(data);

    return {
      text,
      model: modelId,
      finishReason,
      toolCalls,
      usage,
      durationMs: Math.max(0, Math.round(this.now() - startedAt)),
    };
  }

  private buildRequestBody(
    request: AiGenerationRequest,
    contents: Array<Record<string, unknown>>,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = { contents };
    if (request.systemInstruction) {
      body.systemInstruction = { parts: [{ text: request.systemInstruction }] };
    }
    const generationConfig: Record<string, unknown> = {};
    if (typeof request.maxOutputTokens === 'number') {
      generationConfig.maxOutputTokens = request.maxOutputTokens;
    }
    if (request.responseJsonSchema) {
      generationConfig.responseMimeType = 'application/json';
      generationConfig.responseJsonSchema = request.responseJsonSchema;
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: request.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            ...(tool.parametersJsonSchema
              ? { parametersJsonSchema: tool.parametersJsonSchema }
              : {}),
          })),
        },
      ];
    }
    if (Object.keys(generationConfig).length > 0) {
      body.generationConfig = generationConfig;
    }
    return body;
  }

  private async generate(
    apiKey: string,
    request: AiGenerationRequest,
    history: AiMessage[] | null,
    startedAt: number,
    validateModel = false,
  ): Promise<AiGenerationResult> {
    const modelId = await this.resolveModelId(apiKey, request.model, validateModel);
    const contents = buildGeminiContents(request, history);
    const data = await this.requestJson(
      `/models/${encodeURIComponent(modelId)}:generateContent`,
      apiKey,
      { method: 'POST', body: this.buildRequestBody(request, contents) },
    );
    return this.parseGeneration(data, modelId, startedAt);
  }

  async generateText(
    apiKey: string,
    request: AiGenerationRequest,
  ): Promise<AiGenerationResult> {
    const startedAt = this.now();
    const { tools, ...requestWithoutTools } = request;
    return this.generate(apiKey, requestWithoutTools, null, startedAt, false);
  }

  async generateWithTools(
    apiKey: string,
    request: AiGenerationRequest,
  ): Promise<AiGenerationResult> {
    if (!request.tools || request.tools.length === 0) {
      throw new AiProviderError(
        'invalid_request',
        'At least one tool declaration is required for tool generation.',
      );
    }
    const startedAt = this.now();
    const { tools, ...rest } = request;
    return this.generate(apiKey, rest, null, startedAt, false);
  }

  async generateWithHistory(
    apiKey: string,
    request: AiGenerationRequest,
    history: AiMessage[],
  ): Promise<AiGenerationResult> {
    const startedAt = this.now();
    const { tools, ...rest } = request;
    return this.generate(apiKey, rest, history, startedAt, false);
  }

  async testConnection(
    apiKey: string,
    model: string,
  ): Promise<AiConnectionTestResult> {
    const startedAt = this.now();
    let stage: AiConnectionTestStage = 'model_access';
    try {
      const modelInfo = await this.validateModel(apiKey, model);
      stage = 'generation';
      const result = await this.generateText(apiKey, {
        model: modelInfo.id,
        prompt: GEMINI_CONNECTION_TEST_PROMPT,
        maxOutputTokens: GEMINI_CONNECTION_TEST_MAX_OUTPUT_TOKENS,
      });
      if (!result.text.trim()) {
        throw new AiProviderError('invalid_response', SAFE_MESSAGES.invalid_response);
      }
      return {
        ok: true,
        provider: this.id,
        model: modelInfo.id,
        errorCode: null,
        httpStatus: 200,
        message: `${this.displayName} connection succeeded with model ${modelInfo.id}.`,
        failedStage: null,
        usage: result.usage,
        durationMs: Math.max(0, Math.round(this.now() - startedAt)),
        testedAt: new Date(startedAt).toISOString(),
      };
    } catch (error) {
      const providerError =
        error instanceof AiProviderError
          ? error
          : new AiProviderError('unknown', SAFE_MESSAGES.unknown);
      return {
        ok: false,
        provider: this.id,
        model: normalizeGeminiModelId(model),
        errorCode: providerError.code,
        httpStatus: providerError.status ?? null,
        message: providerError.message,
        failedStage: stage,
        usage: null,
        durationMs: Math.max(0, Math.round(this.now() - startedAt)),
        testedAt: new Date(startedAt).toISOString(),
      };
    }
  }
}
