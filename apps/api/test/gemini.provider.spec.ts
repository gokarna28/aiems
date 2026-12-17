import {
  GeminiProvider,
  normalizeGeminiModelId,
} from '../src/modules/ai/providers/gemini.provider';
import {
  AiProviderError,
  type AiGenerationRequest,
  type AiMessage,
} from '../src/modules/ai/ai-provider.interface';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function modelMetadataResponse(
  methods: string[] = ['generateContent'],
): Response {
  return jsonResponse(200, {
    name: 'models/gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    supportedGenerationMethods: methods,
    inputTokenLimit: 128000,
    outputTokenLimit: 8192,
  });
}

function generationResponse(
  text = 'hello',
  extra: Record<string, unknown> = {},
): Response {
  return jsonResponse(200, {
    candidates: [
      {
        content: { parts: [{ text }] },
        finishReason: 'STOP',
        ...extra,
      },
    ],
    usageMetadata: {
      promptTokenCount: 10,
      candidatesTokenCount: 3,
      totalTokenCount: 13,
    },
  });
}

function provider(overrides: Record<string, unknown> = {}) {
  return new GeminiProvider({
    retryBaseDelayMs: 0,
    sleep: async () => {},
    ...overrides,
  });
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('GeminiProvider unified contract', () => {
  it('declares structured output capability', () => {
    expect(provider().capabilities).toEqual({
      textGeneration: true,
      toolCalling: true,
      structuredOutput: true,
      modelListing: true,
    });
  });

  it('normalizes model ids with a models/ prefix', () => {
    expect(normalizeGeminiModelId('models/gemini-3.8-flash')).toBe(
      'gemini-3.8-flash',
    );
  });

  it('tests the connection with model validation and a minimal request', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(modelMetadataResponse())
      .mockResolvedValueOnce(generationResponse('OK'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await provider().testConnection(
      'test-key',
      'gemini-3.8-flash',
    );
    expect(result.ok).toBe(true);
    expect(result.model).toBe('gemini-3.8-flash');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('generates text with one unified method and returns usage metadata', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          candidates: [{ content: { parts: [{ text: 'hello' }] } }],
          usageMetadata: {
            promptTokenCount: 12,
            candidatesTokenCount: 5,
            totalTokenCount: 17,
            thinkingTokenCount: 3,
            cachedContentTokenCount: 4,
          },
        }),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await provider().generate('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'hello',
    });
    expect(result.text).toBe('hello');
    expect(result.usage).toMatchObject({
      inputTokens: 12,
      outputTokens: 5,
      totalTokens: 17,
      thinkingTokens: 3,
      cachedTokens: 4,
    });
    expect(result.toolCalls).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('propagates invalid API key errors from model validation', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(400, {
        error: { message: 'API key not valid. secret-provider-detail' },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const error = await provider()
      .testConnection('bad-key', 'gemini-3.8-flash')
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).code).toBe('invalid_api_key');
    expect((error as Error).message).not.toContain('secret-provider-detail');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects a model that does not support generateContent', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(modelMetadataResponse(['embedContent']));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider().testConnection('test-key', 'gemini-embedding-001'),
    ).rejects.toMatchObject({ code: 'model_not_found' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('maps a missing model (404) to model_not_found', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(404, { error: { message: 'not found' } }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider({ maxRetries: 0 }).generate('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'model_not_found' });
  });

  it('maps rate limit responses and respects retry-after', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'rate limit' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '2' },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const error = await provider({ maxRetries: 0 })
      .generate('test-key', { model: 'gemini-3.8-flash', prompt: 'hello' })
      .catch((err: unknown) => err);
    expect(error).toMatchObject({ code: 'rate_limited' });
    expect((error as AiProviderError).retryAfterMs).toBe(2000);
  });

  it('maps quota exhaustion responses', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(429, {
        error: { message: 'Quota exceeded for this billing project' },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider({ maxRetries: 0 }).generate('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'quota_exceeded' });
  });

  it('retries retryable errors up to the configured limit', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(503, { error: { message: 'unavailable' } }),
      )
      .mockResolvedValueOnce(generationResponse('recovered'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await provider({ maxRetries: 1 }).generate('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'hello',
    });
    expect(result.text).toBe('recovered');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps network failures to a safe error', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new Error('network error'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const error = await provider({ maxRetries: 0 })
      .generate('test-key', { model: 'gemini-3.8-flash', prompt: 'hello' })
      .catch((err: unknown) => err);
    expect(error).toMatchObject({ code: 'network_error' });
    expect((error as Error).message).not.toContain('network error');
  });

  it('maps timeout system codes to connection_timeout', async () => {
    const timeout = Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
    const fetchMock = jest.fn().mockRejectedValue(timeout);
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider({ maxRetries: 0 }).generate('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'connection_timeout' });
  });

  it('lists only models that support generateContent', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        models: [
          {
            name: 'models/gemini-3.8-flash',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-embedding-001',
            supportedGenerationMethods: ['embedContent'],
          },
        ],
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await provider().listModels('test-key');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('gemini-3.8-flash');
  });

  it('sends structured output configuration and returns raw JSON text', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      generationResponse(JSON.stringify({ summary: 'some summary' })),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await provider().generate('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'hello',
      responseJsonSchema: {
        type: 'object',
        properties: { summary: { type: 'string' } },
        required: ['summary'],
      },
    });
    expect(result.text).toBe(JSON.stringify({ summary: 'some summary' }));
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body),
    );
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toEqual({
      type: 'object',
      properties: { summary: { type: 'string' } },
      required: ['summary'],
    });
  });

  it('supports tool declarations and parses function calls', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        candidates: [
          {
            content: {
              parts: [
                {
                  functionCall: {
                    name: 'store_metadata_read',
                    args: {},
                    id: 'call-1',
                  },
                },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 2,
          totalTokenCount: 12,
        },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const request: AiGenerationRequest = {
      model: 'gemini-3.8-flash',
      prompt: 'hello',
      tools: [
        {
          name: 'store_metadata_read',
          description: 'Read store metadata.',
          parametersJsonSchema: {
            type: 'object',
            properties: {},
            additionalProperties: false,
          },
        },
      ],
    };
    const result = await provider().generate('test-key', request);
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]).toMatchObject({
      name: 'store_metadata_read',
      args: {},
      id: 'call-1',
    });
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body),
    );
    expect(body.tools[0].functionDeclarations[0].name).toBe(
      'store_metadata_read',
    );
    expect(body.tools[0].functionDeclarations[0].parametersJsonSchema).toBeDefined();
  });

  it('translates multi-turn history and keeps tool declarations', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      generationResponse('second answer'),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const history: AiMessage[] = [
      { role: 'user', content: [{ kind: 'text', text: 'hello' }] },
      { role: 'model', content: [{ kind: 'text', text: 'first answer' }] },
      {
        role: 'tool',
        content: [
          {
            kind: 'toolResult',
            toolName: 'store_metadata_read',
            toolCallId: 'call-1',
            result: { label: 'UNTRUSTED_TOOL_DATA', data: {} },
          },
        ],
      },
    ];
    const result = await provider().generate(
      'test-key',
      {
        model: 'gemini-3.8-flash',
        prompt: 'follow up',
        tools: [
          {
            name: 'store_metadata_read',
            description: 'Read store metadata.',
            parametersJsonSchema: { type: 'object', properties: {} },
          },
        ],
      },
      history,
    );
    expect(result.text).toBe('second answer');
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body),
    );
    expect(body.contents).toHaveLength(4);
    expect(body.contents[0]).toEqual({
      role: 'user',
      parts: [{ text: 'hello' }],
    });
    expect(body.contents[1]).toEqual({
      role: 'model',
      parts: [{ text: 'first answer' }],
    });
    expect(body.contents[2].role).toBe('user');
    expect(
      body.contents[2].parts[0].functionResponse.name,
    ).toBe('store_metadata_read');
    expect(body.contents[3]).toEqual({
      role: 'user',
      parts: [{ text: 'follow up' }],
    });
    expect(body.tools[0].functionDeclarations[0].name).toBe(
      'store_metadata_read',
    );
  });

  it('maps safety-blocked finish reasons to safety_blocked', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        candidates: [
          { finishReason: 'SAFETY', content: { parts: [{ text: '' }] } },
        ],
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider().generate('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'safety_blocked' });
  });

  it('maps prompt-level block reasons to safety_blocked', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        promptFeedback: { blockReason: 'SAFETY' },
        candidates: [],
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider().generate('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'safety_blocked' });
  });

  it('maps malformed tool-only responses to tool_only_response', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        candidates: [
          {
            finishReason: 'MALFORMED_FUNCTION_CALL',
            content: { parts: [] },
          },
        ],
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider().generate('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'tool_only_response' });
  });

  it('throws a safe invalid_response error for empty candidates', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, { candidates: [] }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      provider().generate('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('uses one shared AiProviderError constructor', () => {
    const error = new AiProviderError(
      'tool_only_response',
      'safe message',
      502,
      { retryAfterMs: 1000 },
    );
    expect(error.code).toBe('tool_only_response');
    expect(error.status).toBe(502);
    expect(error.retryAfterMs).toBe(1000);
  });
});
