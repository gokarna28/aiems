export interface AgentRateLimitRedis {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

export interface AgentRateLimitOptions {
  defaultLimit?: number;
  defaultWindowSeconds?: number;
  limitsByAction?: Record<string, { limit: number; windowSeconds: number }>;
  now?: () => number;
}

export interface AgentRateLimitRequest {
  userId: string;
  organizationId: string;
  action: string;
  limit?: number;
  windowSeconds?: number;
}

export type AgentRateLimitResult =
  | {
      allowed: true;
      reason: 'allowed';
      limit: number;
      remaining: number;
      retryAfterSeconds: 0;
      resetAt: string;
    }
  | {
      allowed: false;
      reason: 'limit_exceeded';
      limit: number;
      remaining: 0;
      retryAfterSeconds: number;
      resetAt: string;
    }
  | {
      allowed: false;
      reason: 'unavailable';
      limit: number;
      remaining: 0;
      retryAfterSeconds: number;
      resetAt: null;
    };

export const DEFAULT_AGENT_RATE_LIMIT = {
  limit: 30,
  windowSeconds: 60,
} as const;

/**
 * Reusable fixed-window rate limiter. INACTIVE in Phase 1: no endpoint calls
 * it and no Phase 1 endpoint returns HTTP 429. Phase 4 activates it for
 * generation turns. Redis failure fails closed with an unavailable result.
 */
export class AgentRateLimiter {
  private readonly defaultLimit: number;
  private readonly defaultWindowSeconds: number;
  private readonly limitsByAction: Record<
    string,
    { limit: number; windowSeconds: number }
  >;
  private readonly now: () => number;

  constructor(
    private readonly redis: AgentRateLimitRedis,
    options: AgentRateLimitOptions = {},
  ) {
    this.defaultLimit = options.defaultLimit ?? DEFAULT_AGENT_RATE_LIMIT.limit;
    this.defaultWindowSeconds =
      options.defaultWindowSeconds ?? DEFAULT_AGENT_RATE_LIMIT.windowSeconds;
    this.limitsByAction = options.limitsByAction ?? {};
    this.now = options.now ?? Date.now;
  }

  async check(request: AgentRateLimitRequest): Promise<AgentRateLimitResult> {
    const actionConfig = this.limitsByAction[request.action];
    const limit = Math.max(
      1,
      Math.round(request.limit ?? actionConfig?.limit ?? this.defaultLimit),
    );
    const windowSeconds = Math.max(
      1,
      Math.round(
        request.windowSeconds ??
          actionConfig?.windowSeconds ??
          this.defaultWindowSeconds,
      ),
    );
    const nowMs = this.now();
    const windowMs = windowSeconds * 1000;
    const windowIndex = Math.floor(nowMs / windowMs);
    const bucketEndMs = (windowIndex + 1) * windowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((bucketEndMs - nowMs) / 1000),
    );
    const resetAt = new Date(bucketEndMs).toISOString();
    const key = [
      'ai:rate',
      encodeURIComponent(request.action),
      encodeURIComponent(request.organizationId),
      encodeURIComponent(request.userId),
      String(windowIndex),
    ].join(':');

    try {
      const count = await this.redis.incr(key);
      if (count === 1) {
        await this.redis.expire(key, windowSeconds);
      }
      if (count > limit) {
        return {
          allowed: false,
          reason: 'limit_exceeded',
          limit,
          remaining: 0,
          retryAfterSeconds,
          resetAt,
        };
      }
      return {
        allowed: true,
        reason: 'allowed',
        limit,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds: 0,
        resetAt,
      };
    } catch {
      return {
        allowed: false,
        reason: 'unavailable',
        limit,
        remaining: 0,
        retryAfterSeconds,
        resetAt: null,
      };
    }
  }
}
