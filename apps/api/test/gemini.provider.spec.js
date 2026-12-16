"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const ai_1 = require("../src/modules/ai");
const gemini_provider_test_utils_1 = require("./gemini.provider.test-utils");
const toolDeclaration = {
    name: 'store_overview',
    description: 'Returns a store overview.',
    parameters: {
        type: 'OBJECT',
        properties: {
            storeId: { type: 'STRING' },
        },
        required: ['storeId'],
    },
};
function jsonResponse(status, body) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}
describe('GeminiProvider (unit)', () => {
    beforeAll(() => {
        if (typeof globalThis.fetch === 'undefined') {
            globalThis.fetch = require('node-fetch');
        }
    });
    it('tests the connection with model validation and a minimal request', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.testConnection('test-key', 'gemini-2.0-flash');
        expect(result.ok).toBe(true);
        expect(result.modelId).toBe('gemini-2.0-flash');
        expect(result.durationMs).toBeGreaterThanOrEqual(0);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    it('returns a structured success result with duration and usage', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [{ content: { parts: [{ text: 'hello' }] } }],
            usageMetadata: {
                promptTokenCount: 12,
                candidatesTokenCount: 5,
                totalTokenCount: 17,
                thinkingTokenCount: 3,
                cachedContentTokenCount: 4,
            },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        });
        expect(result.ok).toBe(true);
        expect(result.text).toBe('hello');
        expect(result.durationMs).toBeGreaterThanOrEqual(0);
        expect(result.usage?.promptTokens).toBe(12);
        expect(result.usage?.completionTokens).toBe(5);
        expect(result.usage?.totalTokens).toBe(17);
        expect(result.usage?.thoughtTokens).toBe(3);
        expect(result.usage?.cachedTokens).toBe(4);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(result.toolCalls).toHaveLength(0);
    });
    it('maps an invalid API key to a safe error', async () => {
        const fetchMock = jest.fn().mockRejectedValue(new Error('invalid key'));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        await expect(provider.testConnection('bad-key', 'gemini-2.0-flash')).rejects.toMatchObject({ code: 'invalid_key' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it('rejects a model that does not support generateContent', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)('generateContent', 'embedContent')));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        await expect(provider.testConnection('test-key', 'gemini-embedding-001')).rejects.toMatchObject({ code: 'model_not_found' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it('maps a missing model (404) to model_not_found', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockRejectedValueOnce(new Error('network error'));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        await expect(provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        })).rejects.toMatchObject({ code: 'model_not_found' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    it('maps rate limit responses', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockRejectedValueOnce(new ai_1.HttpError(429, 'rate limit'));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        await expect(provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        })).rejects.toMatchObject({ code: 'rate_limited' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    it('maps quota exhaustion responses', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockRejectedValueOnce(new ai_1.HttpError(403, 'quota exceeded'));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        await expect(provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        })).rejects.toMatchObject({ code: 'quota_exceeded' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    it('maps network failures', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockRejectedValueOnce(new Error('network error'));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        await expect(provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        })).rejects.toMatchObject({ code: 'network_error' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    it('lists only models that support generateContent', async () => {
        const fetchMock = jest.fn().mockResolvedValue(jsonResponse(200, {
            models: [
                { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
            ],
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.listModels('test-key');
        expect(result.ok).toBe(true);
        expect(result.models).toHaveLength(1);
        expect(result.models[0].id).toBe('gemini-2.0-flash');
    });
    const toolDeclaration = {
        name: 'store_overview',
        description: 'Returns a store overview.',
        parameters: {
            type: 'OBJECT',
            properties: {
                storeId: { type: 'STRING' },
            },
            required: ['storeId'],
        },
    };
    it('generates text and exposes duration', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [{ content: { parts: [{ text: 'hello' }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, totalTokenCount: 13 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        });
        expect(result.ok).toBe(true);
        expect(result.text).toBe('hello');
        expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });
    it('generates structured output and returns the raw JSON text', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [
                {
                    content: {
                        parts: [
                            {
                                text: JSON.stringify({ summary: 'some summary' }),
                            },
                        ],
                    },
                },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, totalTokenCount: 13 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
            output: {
                schema: {
                    type: 'object',
                    properties: { summary: { type: 'string' } },
                    required: ['summary'],
                },
            },
        });
        expect(result.ok).toBe(true);
        expect(result.text).toBe(JSON.stringify({ summary: 'some summary' }));
    });
    it('supports tool declarations and parses function calls', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [
                {
                    content: {
                        parts: [
                            {
                                functionCall: {
                                    name: 'store_overview',
                                    args: { storeId: 'abc' },
                                    id: 'call-1',
                                },
                            },
                        ],
                    },
                },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [{ functionDeclarations: [toolDeclaration] }],
        });
        expect(result.ok).toBe(true);
        expect(result.toolCalls).toHaveLength(1);
        expect(result.toolCalls[0].toolName).toBe('store_overview');
        expect(result.toolCalls[0].args).toEqual({ storeId: 'abc' });
        expect(result.toolCalls[0].toolCallId).toBe('call-1');
        const firstCall = fetchMock.mock.calls[1];
        const body = JSON.parse(String(firstCall[1].body));
        expect(body.tools).toBeDefined();
        expect(Array.isArray(body.tools)).toBe(true);
        expect(body.tools.length).toBeGreaterThanOrEqual(1);
        const firstTool = body.tools[0];
        expect(firstTool.functionDeclarations).toBeDefined();
        expect(Array.isArray(firstTool.functionDeclarations)).toBe(true);
        expect(firstTool.functionDeclarations[0].name).toBe('store_overview');
        expect(firstTool.functionDeclarations[0].parameters).toEqual({
            type: 'OBJECT',
            properties: { storeId: { type: 'STRING' } },
            required: ['storeId'],
        });
    });
    it('supports multi-turn history translation', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [
                {
                    content: {
                        parts: [
                            { text: 'first answer' },
                            {
                                functionCall: {
                                    name: 'store_overview',
                                    args: { storeId: 'abc' },
                                    id: 'call-1',
                                },
                            },
                        ],
                    },
                },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 },
        }))
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [{ content: { parts: [{ text: 'second answer' }] } }],
            usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 3, totalTokenCount: 23 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const firstResult = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [{ functionDeclarations: [toolDeclaration] }],
        });
        expect(firstResult.ok).toBe(true);
        expect(firstResult.text).toBe('first answer');
        expect(firstResult.toolCalls).toHaveLength(1);
        const secondResult = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'follow up',
            tools: [{ functionDeclarations: [toolDeclaration] }],
            history: [
                { role: 'user', content: [{ kind: 'text', text: 'hello' }] },
                { role: 'model', content: [{ kind: 'text', text: 'first answer' }] },
                {
                    role: 'tool',
                    content: [
                        {
                            kind: 'toolResult',
                            toolName: 'store_overview',
                            toolCallId: 'call-1',
                            result: { overview: 'some overview' },
                        },
                    ],
                },
            ],
        });
        expect(secondResult.ok).toBe(true);
        expect(secondResult.text).toBe('second answer');
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });
    it('sends tool-call and tool-result history correctly', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [
                {
                    content: {
                        parts: [
                            { text: 'partial' },
                            {
                                functionCall: {
                                    name: 'store_overview',
                                    args: { storeId: 'abc' },
                                    id: 'call-1',
                                },
                            },
                        ],
                    },
                },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 },
        }))
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [{ content: { parts: [{ text: 'final' }] } }],
            usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 2, totalTokenCount: 22 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const firstResult = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [{ functionDeclarations: [toolDeclaration] }],
        });
        expect(firstResult.ok).toBe(true);
        expect(firstResult.toolCalls).toHaveLength(1);
        expect(firstResult.toolCalls[0].toolCallId).toBe('call-1');
        const secondResult = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'follow up',
            tools: [{ functionDeclarations: [toolDeclaration] }],
            history: [
                { role: 'user', content: [{ kind: 'text', text: 'hello' }] },
                { role: 'model', content: [{ kind: 'toolCall', toolName: 'store_overview', args: { storeId: 'abc' }, toolCallId: 'call-1' }] },
                {
                    role: 'tool',
                    content: [
                        {
                            kind: 'toolResult',
                            toolName: 'store_overview',
                            toolCallId: 'call-1',
                            result: { overview: 'some overview' },
                        },
                    ],
                },
            ],
        });
        expect(secondResult.ok).toBe(true);
        expect(secondResult.text).toBe('final');
        const secondRequestCall = fetchMock.mock.calls[3];
        const secondBody = JSON.parse(String(secondRequestCall[1].body));
        expect(Array.isArray(secondBody.history)).toBe(true);
        expect(secondBody.history).toHaveLength(3);
        const userMessage = secondBody.history[0];
        expect(userMessage.role).toBe('user');
        expect(userMessage.parts).toHaveLength(1);
        expect(userMessage.parts[0].text).toBe('hello');
        const modelMessage = secondBody.history[1];
        expect(modelMessage.role).toBe('model');
        expect(modelMessage.parts).toHaveLength(1);
        expect(modelMessage.parts[0].functionCall).toBeDefined();
        expect(modelMessage.parts[0].functionCall?.name).toBe('store_overview');
        const toolMessage = secondBody.history[2];
        expect(toolMessage.role).toBe('user');
        expect(toolMessage.parts).toHaveLength(1);
        expect(toolMessage.parts[0].functionResponse?.name).toBe('store_overview');
    });
    it('returns cached and thinking token metadata when present', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [{ content: { parts: [{ text: 'cached thought' }] } }],
            usageMetadata: {
                promptTokenCount: 10,
                cachedContentTokenCount: 4,
                candidatesTokenCount: 2,
                totalTokenCount: 12,
                thinkingTokenCount: 1,
            },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        });
        expect(result.ok).toBe(true);
        expect(result.text).toBe('cached thought');
        expect(result.usage?.cachedTokens).toBe(4);
        expect(result.usage?.thoughtTokens).toBe(1);
    });
    it('normalizes model ids that include the models/ prefix', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [{ content: { parts: [{ text: 'ok' }] } }],
            usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'models/gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        });
        expect(result.ok).toBe(true);
        expect(result.modelId).toBe('gemini-2.0-flash');
    });
});
describe('GeminiProvider error behavior', () => {
    it('returns a safe error when a tool-only response has no text', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [
                {
                    content: {
                        parts: [
                            {
                                functionCall: {
                                    name: 'store_overview',
                                    args: { storeId: 'abc' },
                                    id: 'call-1',
                                },
                            },
                        ],
                    },
                },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 0, totalTokenCount: 10 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [{ functionDeclarations: [toolDeclaration] }],
        });
        expect(result.ok).toBe(false);
        expect(result.errorCode).toBe('tool_only_response');
    });
    it('maps safety-blocked finish reasons to safety_blocked', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            candidates: [
                {
                    finishReason: 'SAFETY',
                    content: { parts: [{ text: '' }] },
                },
            ],
            usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        });
        expect(result.ok).toBe(false);
        expect(result.errorCode).toBe('safety_blocked');
    });
    it('maps prompt-level block reasons to safety_blocked on empty candidates', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockResolvedValueOnce(jsonResponse(200, {
            promptFeedback: { blockReason: 'SAFETY' },
            candidates: [],
            usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 0, totalTokenCount: 1 },
        }));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        const result = await provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        });
        expect(result.ok).toBe(false);
        expect(result.errorCode).toBe('safety_blocked');
    });
    it('maps timeout status to connection_timeout', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse(200, (0, gemini_provider_test_utils_1.modelMetadata)()))
            .mockRejectedValueOnce(new ai_1.HttpError(408, 'timeout'));
        globalThis.fetch = fetchMock;
        const provider = new ai_1.GeminiProvider({ retryBaseDelayMs: 0, sleep: async () => { } });
        await expect(provider.generateText('test-key', 'gemini-2.0-flash', {
            prompt: 'hello',
            tools: [],
        })).rejects.toMatchObject({ code: 'connection_timeout' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
//# sourceMappingURL=gemini.provider.spec.js.map