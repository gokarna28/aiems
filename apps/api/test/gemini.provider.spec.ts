import { AiProviderError } from '../src/modules/ai/ai-provider.interface';
import {
  GEMINI_API_BASE_URL,
  GeminiProvider,
  normalizeGeminiModelId,
} from '../src/modules/ai/providers/gemini.provider';
import type { AiMessage } from '@aiem/types';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function modelMetadata(overrides: Record<string, unknown> = {}) {
  return {
    name: 'models/gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    supportedGenerationMethods: ['generateContent', 'countTokens'],
    inputTokenLimit: 1_000_000,
    outputTokenLimit: 65_536,
    ...overrides,
  };
}

function generationResponse(
  text = 'OK',
  opts: {
    finishReason?: string;
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
    cachedContentTokenCount?: number;
    thinkingTokenCount?: number;
    blockedFinishReason?: string;
    blockReason?: string;
  } = {},
): Record<string, unknown> {
  const {
    finishReason = 'STOP',
    promptTokenCount = 5,
    candidatesTokenCount = 1,
    totalTokenCount = 6,
    cachedContentTokenCount = 0,
    thinkingTokenCount = 0,
    blockedFinishReason,
    blockReason,
  } = opts;
  const candidates =
    blockedFinishReason || blockReason
      ? []
      : [
          {
            content: { parts: [{ text }] },
            finishReason,
          },
        ];
  return {
    candidates,
    promptFeedback: blockReason
      ? { blockReason }
      : undefined,
    usageMetadata: {
      promptTokenCount,
      candidatesTokenCount,
      totalTokenCount,
      cachedContentTokenCount,
      thinkingTokenCount,
    },
  };
}

function generationResponseWithToolCall(
  toolName: string,
  args: Record<string, unknown>,
  text = '',
  finishReason = 'STOP',
): Record<string, unknown> {
  return {
    candidates: [
      {
        content: {
          parts: [
            { text },
            {
              functionCall: {
                name: toolName,
                args,
              },
            },
          ],
        },
        finishReason,
      },
    ],
    usageMetadata: {
      promptTokenCount: 5,
      candidatesTokenCount: 1,
      totalTokenCount: 6,
      cachedContentTokenCount: 0,
      thinkingTokenCount: 0,
    },
  };
}

describe('GeminiProvider (unit)', () => {
  it('tests the connection with model validation and a minimal request', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockResolvedValueOnce(jsonResponse(200, generationResponse()));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const result = await provider.testConnection(
      'test-gemini-key',
      'gemini-3.8-flash',
    );

    expect(result).toMatchObject({
      ok: true,
      model: 'gemini-3.8-flash',
      usage: {
        inputTokens: 5,
        outputTokens: 1,
        totalTokens: 6,
        cachedTokens: 0,
        thinkingTokens: 0,
      },
    });
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [modelUrl, modelInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const [generateUrl, generateInit] = fetchMock.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(modelUrl).toBe(
      `${GEMINI_API_BASE_URL}/models/gemini-3.8-flash`,
    );
    expect(modelUrl).not.toContain('test-gemini-key');
    expect(generateUrl).toBe(
      `${GEMINI_API_BASE_URL}/models/gemini-3.8-flash:generateContent`,
    );
    expect(modelInit.headers).toMatchObject({
      'x-goog-api-key': 'test-gemini-key',
    });
    expect(generateInit.method).toBe('POST');
    const body = JSON.parse(String(generateInit.body));
    expect(body.contents[0].parts[0].text).toContain('OK');
    expect(body.generationConfig.maxOutputTokens).toBe(512);
    expect(body).not.toHaveProperty('temperature');
  });

  it('returns a structured success result with duration and usage', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockResolvedValueOnce(
        jsonResponse(200, generationResponse('OK', { cachedContentTokenCount: 2 })),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({
      retryBaseDelayMs: 0,
      sleep: async () => {},
    });
    const result = await provider.testConnection('test-key', 'gemini-3.8-flash');

    expect(result.ok).toBe(true);
    expect(result.httpStatus).toBe(200);
    expect(result.usage?.cachedTokens).toBe(2);
  });

  it('maps an invalid API key to a safe error', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: {
            code: 400,
            message: 'API key not valid. Please pass a valid API key.',
            status: 'INVALID_ARGUMENT',
          },
        }),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const error = await provider
      .testConnection('secret-invalid-key', 'gemini-3.8-flash')
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).code).toBe('invalid_api_key');
    expect((error as AiProviderError).message).not.toContain(
      'secret-invalid-key',
    );
  });

  it('rejects a model that does not support generateContent', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(
        200,
        modelMetadata({ supportedGenerationMethods: ['embedContent'] }),
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const result = await provider.testConnection('test-key', 'gemini-embedding-001');

    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('model_not_found');
    expect(result.failedStage).toBe('model_access');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('maps a missing model (404) to model_not_found', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockResolvedValue(
        jsonResponse(404, {
          error: { code: 404, message: 'models/missing was not found', status: 'NOT_FOUND' },
        }),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'model_not_found' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps rate limit responses', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockResolvedValue(
        jsonResponse(429, {
          error: { code: 429, message: 'Rate limit exceeded', status: 'RATE_LIMIT' },
        }),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps quota exhaustion responses', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockResolvedValue(
        jsonResponse(429, {
          error: {
            code: 429,
            message: 'Resource has been exhausted (e.g. check quota).',
            status: 'RESOURCE_EXHAUSTED',
          },
        }),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'quota_exceeded' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps network failures', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockRejectedValue(new TypeError('fetch failed'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'network_error' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('lists only models that support generateContent', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        models: [
          modelMetadata(),
          {
            name: 'models/gemini-embedding-001',
            displayName: 'Gemini Embedding',
            supportedGenerationMethods: ['embedContent'],
          },
        ],
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const models = await provider.listModels('test-key');
    expect(models).toEqual([
      {
        id: 'gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        inputTokenLimit: 1_000_000,
        outputTokenLimit: 65_536,
      },
    ]);
  });

  it('generates text and exposes duration', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, generationResponse('Answer')));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({
      retryBaseDelayMs: 0,
      sleep: async () => {},
      now: () => 1000,
    });
    const result = await provider.generateText('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'Return text',
    });

    expect(result).toMatchObject({
      text: 'Answer',
      model: 'gemini-3.8-flash',
      finishReason: 'STOP',
      durationMs: 0,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts[0].text).toBe('Return text');
  });

  it('generates structured output and returns the raw JSON text', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, generationResponse('{"answer":"ok"}')));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const result = await provider.generateText('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'Return JSON',
      systemInstruction: 'Be brief.',
      responseJsonSchema: {
        type: 'object',
        properties: { answer: { type: 'string' } },
      },
    });

    expect(result).toMatchObject({
      text: '{"answer":"ok"}',
      model: 'gemini-3.8-flash',
      finishReason: 'STOP',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] });
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toBeDefined();
  });

  it('supports tool declarations and parses function calls', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        jsonResponse(200, generationResponseWithToolCall('store_overview', { storeId: 'store-1' })),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const result = await provider.generateWithTools('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'Read the store overview',
      tools: [
        {
          name: 'store_overview',
          description: 'Read KPI overview',
          parametersJsonSchema: {
            type: 'object',
            properties: { storeId: { type: 'string' } },
          },
        },
      ],
    });

    expect(result.toolCalls).toEqual([
      { name: 'store_overview', args: { storeId: 'store-1' } },
    ]);
    expect(result.text).toBe('');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.tools[0].functionDeclarations[0].name).toBe('store_overview');
  });

  it('supports multi-turn history translation', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, generationResponse('Electronics')));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const history: AiMessage[] = [
      {
        role: 'system',
        content: [{ kind: 'text', text: 'You summarize ecommerce data.' }],
      },
      {
        role: 'user',
        content: [{ kind: 'text', text: 'My store sells electronics.' }],
      },
      {
        role: 'model',
        content: [{ kind: 'text', text: 'Understood.' }],
      },
      {
        role: 'user',
        content: [{ kind: 'text', text: 'What type of products does my store sell?' }],
      },
    ];
    const result = await provider.generateWithHistory('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'Reply',
    }, history);

    expect(result.text).toBe('Electronics');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.contents).toHaveLength(5);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'You summarize ecommerce data.' }] });
    const lastUserMessage = body.contents[body.contents.length - 1];
    expect(lastUserMessage.role).toBe('user');
    expect(lastUserMessage.parts).toEqual([{ text: 'Reply' }]);
  });

  it('sends tool-call and tool-result history correctly', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, generationResponse('Final answer')));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const history: AiMessage[] = [
      {
        role: 'model',
        content: [
          {
            kind: 'toolCall',
            toolName: 'get_store_sales_summary',
            args: { start_date: '2026-12-01', end_date: '2026-12-15' },
            toolCallId: 'tool-1',
          },
        ],
      },
      {
        role: 'function',
        content: [
          {
            kind: 'toolResult',
            toolName: 'get_store_sales_summary',
            toolCallId: 'tool-1',
            result: { total_orders: 120, gross_sales: 150000 },
          },
        ],
      },
      {
        role: 'user',
        content: [{ kind: 'text', text: 'Summarize now.' }],
      },
    ];
    const result = await provider.generateWithHistory('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'Summarize now.',
    }, history);

    expect(result.text).toBe('Final answer');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.contents).toHaveLength(4);
    expect(body.contents[0].role).toBe('model');
    const firstParts = body.contents[0].parts as Array<Record<string, unknown>>;
    expect(firstParts).toEqual([
      {
        functionCall: {
          name: 'get_store_sales_summary',
          args: { start_date: '2026-12-01', end_date: '2026-12-15' },
          id: 'tool-1',
        },
      },
    ]);
    expect(body.contents[1].role).toBe('function');
    const secondParts = body.contents[1].parts as Array<Record<string, unknown>>;
    expect(secondParts).toEqual([
      {
        functionResponse: {
          name: 'get_store_sales_summary',
          response: { total_orders: 120, gross_sales: 150000 },
        },
      },
    ]);
  });

  it('returns cached and thinking token metadata when present', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(
        jsonResponse(200, generationResponse('OK', {
          cachedContentTokenCount: 4,
          thinkingTokenCount: 7,
        })),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    const result = await provider.generateText('test-key', {
      model: 'gemini-3.8-flash',
      prompt: 'Reply',
    });

    expect(result.usage).toMatchObject({
      cachedTokens: 4,
      thinkingTokens: 7,
    });
  });

  it('normalizes model ids that include the models/ prefix', () => {
    expect(normalizeGeminiModelId('models/gemini-3.8-flash')).toBe(
      'gemini-3.8-flash',
    );
    expect(normalizeGeminiModelId(' gemini-3.8-flash ')).toBe(
      'gemini-3.8-flash',
    );
  });
});

describe('GeminiProvider error behavior', () => {
  it('returns a safe error when a tool-only response has no text', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, generationResponse('', { finishReason: 'STOP' })));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateWithTools('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'Call a tool',
        tools: [{ name: 'tool', description: 'Tool' }],
      }),
    ).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('maps safety-blocked finish reasons to safety_blocked', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, generationResponse('OK', { finishReason: 'SAFETY' })));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'Reply',
      }),
    ).rejects.toMatchObject({ code: 'safety_blocked' });
  });

  it('maps prompt-level block reasons to safety_blocked on empty candidates', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, generationResponse('', { blockReason: 'SAFETY' })));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'Reply',
      }),
    ).rejects.toMatchObject({ code: 'safety_blocked' });
  });

  it('maps timeout status to connection_timeout', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, modelMetadata()))
      .mockResolvedValue(
        jsonResponse(408, { error: { code: 408, message: 'Request timeout', status: 'DEADLINE_EXCEEDED' } }),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => {} });
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'Reply',
      }),
    ).rejects.toMatchObject({ code: 'connection_timeout' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
