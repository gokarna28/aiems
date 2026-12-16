import {
  AiProviderError,
  type AiConnectionTestResult,
  type AiGenerationRequest,
  type AiGenerationResult,
  type AiModelInfo,
  type AiProvider,
  type AiProviderCapabilities,
  type AiToolCall,
  type AiUsageMetadata,
} from '../ai-provider.interface';

export const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_REQUEST_TIMEOUT_MS = 20_000;

/**
 * Verified against the Gemini API model docs (December 2026).
 * The default can be overridden with GEMINI_DEFAULT_MODEL, and the admin UI can
 * replace it without a code change.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

const SAFE_MESSAGES: Record<string, string> = {
  invalid_api_key:
    'Gemini rejected the API key. Check that the key is valid and active.',
  unsupported_model:
    'The selected model is not available for content generation with this API key.',
  rate_limited: 'Gemini rate limit reached. Try again in a moment.',
  quota_exhausted:
    'Gemini quota is exhausted. Check the Google AI project billing and quotas.',
  network_error:
    'Could not reach Gemini. Check the server network connection and try again.',
  provider_unavailable: 'Gemini is temporarily unavailable. Try again later.',
  invalid_request: 'Gemini rejected the request.',
  invalid_response: 'Gemini returned an unexpected response.',
  not_configured: 'Gemini credentials are not configured.',
  unknown: 'Gemini request failed.',
};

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

function mapGeminiError(status: number, body: unknown): AiProviderError {
  const errorBody = asRecord(asRecord(body).error);
  const rawText = [
    typeof errorBody.message === 'string' ? errorBody.message : '',
    typeof errorBody.status === 'string' ? errorBody.status : '',
  ]
    .join(' ')
    .toLowerCase();

  if (status === 400) {
    if (rawText.includes('api key') || rawText.includes('api_key')) {
      return new AiProviderError(
        'invalid_api_key',
        SAFE_MESSAGES.invalid_api_key!,
        status,
      );
    }
    return new AiProviderError(
      'invalid_request',
      SAFE_MESSAGES.invalid_request!,
      status,
    );
  }
  if (status === 401 || status === 403) {
    return new AiProviderError(
      'invalid_api_key',
      SAFE_MESSAGES.invalid_api_key!,
      status,
    );
  }
  if (status === 404) {
    return new AiProviderError(
      'unsupported_model',
      SAFE_MESSAGES.unsupported_model!,
      status,
    );
  }
  if (status === 429) {
    if (
      rawText.includes('quota') ||
      rawText.includes('billing') ||
      rawText.includes('resource_exhausted')
    ) {
      return new AiProviderError(
        'quota_exhausted',
        SAFE_MESSAGES.quota_exhausted!,
        status,
      );
    }
    return new AiProviderError(
      'rate_limited',
      SAFE_MESSAGES.rate_limited!,
      status,
    );
  }
  if (status >= 500) {
    return new AiProviderError(
      'provider_unavailable',
      SAFE_MESSAGES.provider_unavailable!,
      status,
    );
  }
  return new AiProviderError('unknown', SAFE_MESSAGES.unknown!, status);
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

  private async requestJson(
    path: string,
    apiKey: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(`${GEMINI_API_BASE_URL}${path}`, {
        method: init.method,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new AiProviderError('network_error', SAFE_MESSAGES.network_error!);
    }

    const rawText = await response.text().catch(() => '');
    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      throw mapGeminiError(response.status, parsed);
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new AiProviderError(
        'invalid_response',
        SAFE_MESSAGES.invalid_response!,
        response.status,
      );
    }
    return parsed as Record<string, unknown>;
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
    const data = await this.requestJson(
      `/models/${encodeURIComponent(modelId)}`,
      apiKey,
      { method: 'GET' },
    );
    const methods = Array.isArray(data.supportedGenerationMethods)
      ? data.supportedGenerationMethods
      : [];
    if (!methods.includes('generateContent')) {
      throw new AiProviderError(
        'unsupported_model',
        SAFE_MESSAGES.unsupported_model!,
      );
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

  private parseGeneration(
    data: Record<string, unknown>,
    modelId: string,
  ): AiGenerationResult {
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    const first = asRecord(candidates[0]);
    if (candidates.length === 0 || !candidates[0]) {
      throw new AiProviderError(
        'invalid_response',
        'Gemini returned no candidates. The prompt may be blocked by safety filters.',
      );
    }

    const content = asRecord(first.content);
    const parts = Array.isArray(content.parts) ? content.parts : [];
    let text = '';
    const toolCalls: AiToolCall[] = [];
    for (const rawPart of parts) {
      const part = asRecord(rawPart);
      if (typeof part.text === 'string' && part.thought !== true) {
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

    const usageRaw = asRecord(data.usageMetadata);
    const usage: AiUsageMetadata = {
      inputTokens: asNumberOrNull(usageRaw.promptTokenCount),
      outputTokens: asNumberOrNull(usageRaw.candidatesTokenCount),
      totalTokens: asNumberOrNull(usageRaw.totalTokenCount),
    };

    return {
      text,
      model: modelId,
      finishReason:
        typeof first.finishReason === 'string' ? first.finishReason : null,
      toolCalls,
      usage,
    };
  }

  private buildRequestBody(request: AiGenerationRequest): Record<string, unknown> {
    const body: Record<string, unknown> = {
      contents: [
        {
          role: 'user',
          parts: [{ text: request.prompt }],
        },
      ],
    };
    if (request.systemInstruction) {
      body.systemInstruction = { parts: [{ text: request.systemInstruction }] };
    }
    const generationConfig: Record<string, unknown> = {};
    if (typeof request.maxOutputTokens === 'number') {
      generationConfig.maxOutputTokens = request.maxOutputTokens;
    }
    if (typeof request.temperature === 'number') {
      generationConfig.temperature = request.temperature;
    }
    if (request.responseJsonSchema) {
      generationConfig.responseMimeType = 'application/json';
      generationConfig.responseJsonSchema = request.responseJsonSchema;
    }
    if (Object.keys(generationConfig).length > 0) {
      body.generationConfig = generationConfig;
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
    return body;
  }

  private async generate(
    apiKey: string,
    request: AiGenerationRequest,
  ): Promise<AiGenerationResult> {
    const modelId = normalizeGeminiModelId(request.model);
    if (!modelId) {
      throw new AiProviderError(
        'unsupported_model',
        SAFE_MESSAGES.unsupported_model!,
      );
    }
    const data = await this.requestJson(
      `/models/${encodeURIComponent(modelId)}:generateContent`,
      apiKey,
      { method: 'POST', body: this.buildRequestBody(request) },
    );
    return this.parseGeneration(data, modelId);
  }

  async generateText(
    apiKey: string,
    request: AiGenerationRequest,
  ): Promise<AiGenerationResult> {
    const { tools: _tools, ...rest } = request;
    return this.generate(apiKey, rest);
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
    return this.generate(apiKey, request);
  }

  async testConnection(
    apiKey: string,
    model: string,
  ): Promise<AiConnectionTestResult> {
    const modelInfo = await this.validateModel(apiKey, model);
    const result = await this.generateText(apiKey, {
      model: modelInfo.id,
      prompt: 'Reply with the single word OK.',
      maxOutputTokens: 16,
      temperature: 0,
    });
    if (!result.text.trim() && result.toolCalls.length === 0) {
      throw new AiProviderError(
        'invalid_response',
        SAFE_MESSAGES.invalid_response!,
      );
    }
    return { ok: true, model: modelInfo.id, usage: result.usage };
  }
}
