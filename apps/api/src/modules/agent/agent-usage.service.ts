import type { UsageMeter, UsageRecordInput } from '@aiem/entitlements';

export type UsageMeterLike = Pick<UsageMeter, 'record'>;

export interface AgentUsageInput {
  organizationId: string;
  storeId?: string | null;
  requestCount?: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  now?: Date;
}

function requireId(value: string | null | undefined, name: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) {
    throw new Error(`${name} is required`);
  }
  return trimmed;
}

function tokenCount(value: number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

/**
 * Reusable AI usage recorder built on the existing usage_records table.
 * INACTIVE in Phase 1: no Phase 1 path calls this service. Phase 4 activates
 * it for actual aiRequests and aiTokens metering.
 */
export class AgentUsageRecorder {
  constructor(private readonly meter: UsageMeterLike) {}

  async recordRequest(input: AgentUsageInput): Promise<void> {
    return this.recordTurn(input);
  }

  async recordTokens(input: AgentUsageInput): Promise<void> {
    return this.recordTurn(input);
  }

  async recordTurn(input: AgentUsageInput): Promise<void> {
    const organizationId = requireId(input.organizationId, 'organizationId');
    const requestCount = Math.max(0, Math.round(input.requestCount ?? 0));
    const inputTokens = tokenCount(input.inputTokens);
    const outputTokens = tokenCount(input.outputTokens);
    const totalTokens =
      input.totalTokens === null || input.totalTokens === undefined
        ? inputTokens + outputTokens
        : tokenCount(input.totalTokens);
    if (requestCount === 0 && inputTokens === 0 && outputTokens === 0 && totalTokens === 0) {
      return;
    }
    const record: UsageRecordInput = {
      organizationId,
      storeId: input.storeId ? requireId(input.storeId, 'storeId') : null,
      aiRequests: requestCount,
      aiTokens: totalTokens,
      now: input.now,
    };
    await this.meter.record(record);
  }
}
