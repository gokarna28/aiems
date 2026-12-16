import { AiProviderError } from '../src/modules/ai/ai-provider.interface';
import {
  GEMINI_API_BASE_URL,
  GeminiProvider,
  normalizeGeminiModelId,
} from '../src/modules/ai/providers/gemini.provider';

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

function generationResponse(text = 'OK') {
  return {
    candidates: [
      {
        content: { role: 'model', parts: [{ text }] },
        finishReason: 'STOP',
      },
    ],
    usageMetadata: {
      promptTokenCount: 5,
      candidatesTokenCount: 1,
      totalTokenCount: 6,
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

    const provider = new GeminiProvider();
    const result = await provider.testConnection(
      'test-gemini-key',
      'gemini-3.8-flash',
    );

    expect(result).toMatchObject({
      ok: true,
      model: 'gemini-3.8-flash',
      usage: { inputTokens: 5, outputTokens: 1, totalTokens: 6 },
    });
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
    expect(body.generationConfig.maxOutputTokens).toBe(16);
  });

  it('maps an invalid API key to a safe error', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(
      jsonResponse(400, {
        error: {
          code: 400,
          message: 'API key not valid. Please pass a valid API key.',
          status: 'INVALID_ARGUMENT',
        },
      }),
    ) as unknown as typeof fetch;

    const provider = new GeminiProvider();
    const error = await provider
      .testConnection('secret-invalid-key', 'gemini-3.8-flash')
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as AiProviderError).code).toBe('invalid_api_key');
    expect((error as AiProviderError).message).not.toContain(
      'secret-invalid-key',
    );
    expect((error as AiProviderError).message).not.toContain(
      'INVALID_ARGUMENT',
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

    const provider = new GeminiProvider();
    await expect(
      provider.testConnection('test-key', 'gemini-embedding-001'),
    ).rejects.toMatchObject({ code: 'unsupported_model' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('maps a missing model (404) to unsupported_model', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(
      jsonResponse(404, {
        error: { code: 404, message: 'models/missing was not found', status: 'NOT_FOUND' },
      }),
    ) as unknown as typeof fetch;

    const provider = new GeminiProvider();
    await expect(
      provider.validateModel('test-key', 'missing-model'),
    ).rejects.toMatchObject({ code: 'unsupported_model' });
  });

  it('maps rate limit responses', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(
      jsonResponse(429, {
        error: { code: 429, message: 'Rate limit exceeded', status: 'RATE_LIMIT' },
      }),
    ) as unknown as typeof fetch;

    const provider = new GeminiProvider();
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('maps quota exhaustion responses', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(
      jsonResponse(429, {
        error: {
          code: 429,
          message: 'Resource has been exhausted (e.g. check quota).',
          status: 'RESOURCE_EXHAUSTED',
        },
      }),
    ) as unknown as typeof fetch;

    const provider = new GeminiProvider();
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'quota_exhausted' });
  });

  it('maps network failures', async () => {
    globalThis.fetch = jest
      .fn()
      .mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch;

    const provider = new GeminiProvider();
    await expect(
      provider.generateText('test-key', {
        model: 'gemini-3.8-flash',
        prompt: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'network_error' });
  });

  it('lists only models that support generateContent', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(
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
    ) as unknown as typeof fetch;

    const provider = new GeminiProvider();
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

  it('generates text with the requested model and structured output config', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, generationResponse('{"answer":"ok"}')),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider();
    const result = await provider.generateText('test-key', {
      model: 'models/gemini-3.8-flash',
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
    expect(url).toContain('/models/gemini-3.8-flash:generateContent');
    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] });
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toBeDefined();
  });

  it('supports tool declarations and parses function calls', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                {
                  functionCall: {
                    name: 'store_overview',
                    args: { storeId: 'store-1' },
                  },
                },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new GeminiProvider();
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
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.tools[0].functionDeclarations[0].name).toBe('store_overview');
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
