import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  AgentRateLimiter,
  type AgentRateLimitRedis,
} from '../src/modules/agent/agent-rate-limit.service';
import {
  SafeAiLogger,
  sanitizeSafeAiLogFields,
} from '../src/modules/agent/agent-safe-logger';
import { AgentUsageRecorder } from '../src/modules/agent/agent-usage.service';

class FakeRedis implements AgentRateLimitRedis {
  counts = new Map<string, number>();
  expires: Array<{ key: string; seconds: number }> = [];
  failIncr = false;
  failExpire = false;

  async incr(key: string): Promise<number> {
    if (this.failIncr) throw new Error('redis down');
    const next = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, next);
    return next;
  }

  async expire(key: string, seconds: number): Promise<unknown> {
    if (this.failExpire) throw new Error('redis down');
    this.expires.push({ key, seconds });
    return 1;
  }
}

describe('AgentUsageRecorder (inactive infrastructure)', () => {
  function fakeMeter() {
    return { record: jest.fn().mockResolvedValue(undefined) };
  }

  it('records aiRequests and aiTokens against trusted organization and store', async () => {
    const meter = fakeMeter();
    const recorder = new AgentUsageRecorder(meter);
    const now = new Date('2026-12-17T10:00:00.000Z');
    await recorder.recordTurn({
      organizationId: 'org-1',
      storeId: 'store-1',
      requestCount: 1,
      inputTokens: 10,
      outputTokens: 5,
      now,
    });
    expect(meter.record).toHaveBeenCalledWith({
      organizationId: 'org-1',
      storeId: 'store-1',
      aiRequests: 1,
      aiTokens: 15,
      now,
    });
  });

  it('uses totalTokens when provided and skips empty records', async () => {
    const meter = fakeMeter();
    const recorder = new AgentUsageRecorder(meter);
    await recorder.recordTokens({
      organizationId: 'org-1',
      storeId: null,
      totalTokens: 42,
    });
    expect(meter.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        storeId: null,
        aiRequests: 0,
        aiTokens: 42,
      }),
    );

    meter.record.mockClear();
    await recorder.recordRequest({
      organizationId: 'org-1',
      requestCount: 0,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
    });
    expect(meter.record).not.toHaveBeenCalled();
  });

  it('requires an organization ID and keeps a clear inactive extension point', async () => {
    const meter = fakeMeter();
    const recorder = new AgentUsageRecorder(meter);
    await expect(
      recorder.recordRequest({ organizationId: '', storeId: 's1' }),
    ).rejects.toThrow('organizationId is required');
    expect(meter.record).not.toHaveBeenCalled();
  });
});

describe('AgentRateLimiter (inactive infrastructure)', () => {
  it('allows requests under the limit and denies requests over it with retry-after', async () => {
    const redis = new FakeRedis();
    const nowMs = Date.UTC(2026, 11, 17, 0, 0, 10);
    const limiter = new AgentRateLimiter(redis, {
      defaultLimit: 2,
      defaultWindowSeconds: 60,
      now: () => nowMs,
    });
    const request = {
      userId: 'user-1',
      organizationId: 'org-1',
      action: 'agent.turn',
    };
    const first = await limiter.check(request);
    expect(first).toMatchObject({
      allowed: true,
      reason: 'allowed',
      limit: 2,
      remaining: 1,
    });
    const second = await limiter.check(request);
    expect(second).toMatchObject({
      allowed: true,
      remaining: 0,
    });
    const third = await limiter.check(request);
    expect(third).toMatchObject({
      allowed: false,
      reason: 'limit_exceeded',
      limit: 2,
      remaining: 0,
      retryAfterSeconds: 50,
    });
    expect(third.resetAt).toBe('2026-12-17T00:01:00.000Z');
  });

  it('resets after the fixed window passes', async () => {
    const redis = new FakeRedis();
    let nowMs = Date.UTC(2026, 11, 17, 0, 0, 10);
    const limiter = new AgentRateLimiter(redis, {
      defaultLimit: 1,
      defaultWindowSeconds: 60,
      now: () => nowMs,
    });
    const request = {
      userId: 'user-1',
      organizationId: 'org-1',
      action: 'agent.turn',
    };
    expect((await limiter.check(request)).allowed).toBe(true);
    expect((await limiter.check(request)).allowed).toBe(false);
    nowMs += 60_000;
    const nextWindow = await limiter.check(request);
    expect(nextWindow.allowed).toBe(true);
  });

  it('separates keys by user, organization, and action', async () => {
    const redis = new FakeRedis();
    const limiter = new AgentRateLimiter(redis, {
      defaultLimit: 1,
      defaultWindowSeconds: 60,
      now: () => Date.UTC(2026, 11, 17, 0, 0, 10),
    });
    expect(
      (await limiter.check({
        userId: 'user-1',
        organizationId: 'org-1',
        action: 'turn',
      })).allowed,
    ).toBe(true);
    expect(
      (await limiter.check({
        userId: 'user-1',
        organizationId: 'org-1',
        action: 'turn',
      })).allowed,
    ).toBe(false);
    expect(
      (await limiter.check({
        userId: 'user-2',
        organizationId: 'org-1',
        action: 'turn',
      })).allowed,
    ).toBe(true);
    expect(
      (await limiter.check({
        userId: 'user-1',
        organizationId: 'org-2',
        action: 'turn',
      })).allowed,
    ).toBe(true);
    expect(
      (await limiter.check({
        userId: 'user-1',
        organizationId: 'org-1',
        action: 'other',
      })).allowed,
    ).toBe(true);
    expect(redis.expires).toHaveLength(4);
    expect(redis.expires.every((entry) => entry.seconds === 60)).toBe(true);
    expect(redis.expires[0]!.key).toContain('turn');
    expect(redis.expires[0]!.key).toContain('org-1');
    expect(redis.expires[0]!.key).toContain('user-1');
  });

  it('supports per-action limits with safe defaults', async () => {
    const redis = new FakeRedis();
    const limiter = new AgentRateLimiter(redis, {
      limitsByAction: { 'agent.turn': { limit: 3, windowSeconds: 30 } },
      now: () => 0,
    });
    const result = await limiter.check({
      userId: 'u1',
      organizationId: 'o1',
      action: 'agent.turn',
    });
    expect(result).toMatchObject({ limit: 3, allowed: true });
    expect(redis.expires[0]!.seconds).toBe(30);
  });

  it('fails closed with unavailable on Redis increment or expire failure', async () => {
    const redis = new FakeRedis();
    const limiter = new AgentRateLimiter(redis, {
      now: () => 0,
    });
    const request = {
      userId: 'user-1',
      organizationId: 'org-1',
      action: 'agent.turn',
    };

    redis.failIncr = true;
    expect(await limiter.check(request)).toEqual({
      allowed: false,
      reason: 'unavailable',
      limit: 30,
      remaining: 0,
      retryAfterSeconds: 60,
      resetAt: null,
    });

    redis.failIncr = false;
    redis.failExpire = true;
    expect(await limiter.check(request)).toMatchObject({
      allowed: false,
      reason: 'unavailable',
    });
  });
});

describe('SafeAiLogger', () => {
  it('keeps only allow-listed safe fields and drops prompts, outputs, secrets, and PII', () => {
    const sink = jest.fn();
    const logger = new SafeAiLogger(sink);
    const safe = logger.log({
      organizationId: 'org-1',
      storeId: 'store-1',
      conversationId: 'conv-1',
      userId: 'user-1',
      requestId: 'req-1',
      toolName: 'store.metadata.read',
      success: true,
      durationMs: 12.6,
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      errorCode: 'invalid_arguments',
      prompt: 'secret customer prompt',
      modelOutput: 'secret model output',
      apiKey: 'AIzaSy-secret-api-key',
      systemInstruction: 'hidden system prompt',
      rawToolPayload: { orderNote: 'private text' },
      customerEmail: 'customer@example.com',
      decryptedSecret: 'password',
    });

    expect(safe).toEqual({
      organizationId: 'org-1',
      storeId: 'store-1',
      conversationId: 'conv-1',
      userId: 'user-1',
      requestId: 'req-1',
      toolName: 'store.metadata.read',
      success: true,
      durationMs: 13,
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      errorCode: 'invalid_arguments',
    });
    expect(sink).toHaveBeenCalledWith(safe);
    const text = JSON.stringify(safe);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('customer@example.com');
    expect(text).not.toContain('private text');
    expect(text).not.toContain('AIzaSy');
  });

  it('strips control characters and invalid numeric values', () => {
    const sanitized = sanitizeSafeAiLogFields({
      organizationId: 'org\u0000-1',
      durationMs: -5,
      inputTokens: Number.NaN,
      success: 'yes',
    });
    expect(sanitized).toEqual({ organizationId: 'org-1' });
  });
});

describe('Phase 1 inactive infrastructure wiring', () => {
  it('has no call sites for the usage recorder or rate limiter in API source', () => {
    const apiSrc = path.resolve(__dirname, '../src');
    const offenders: string[] = [];
    const walk = (folder: string): void => {
      for (const entry of readdirSync(folder)) {
        const full = path.join(folder, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
          continue;
        }
        if (!full.endsWith('.ts')) continue;
        if (
          full.endsWith('agent-usage.service.ts') ||
          full.endsWith('agent-rate-limit.service.ts')
        ) {
          continue;
        }
        const source = readFileSync(full, 'utf8');
        if (
          /AgentUsageRecorder|AgentRateLimiter/.test(source)
        ) {
          offenders.push(path.relative(apiSrc, full));
        }
      }
    };
    walk(apiSrc);
    expect(offenders).toEqual([]);
  });
});
