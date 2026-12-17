export interface SafeAiLogFields {
  organizationId?: string;
  storeId?: string;
  conversationId?: string;
  userId?: string;
  requestId?: string;
  toolName?: string;
  success?: boolean;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  errorCode?: string;
}

const STRING_FIELDS = [
  'organizationId',
  'storeId',
  'conversationId',
  'userId',
  'requestId',
  'toolName',
  'errorCode',
] as const;

const NUMBER_FIELDS = [
  'durationMs',
  'inputTokens',
  'outputTokens',
  'totalTokens',
] as const;

function cleanString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const withoutControls = value.replace(
    /[\u0000-\u001F\u007F]/g,
    '',
  );
  const trimmed = withoutControls.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, 128);
}

function cleanNonNegativeInteger(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  if (value < 0) return undefined;
  return Math.round(value);
}

/**
 * Accepts only allow-listed fields. Prompts, model outputs, API keys, raw tool
 * payloads, customer personal data, and unknown fields are dropped.
 */
export function sanitizeSafeAiLogFields(
  input: Record<string, unknown>,
): SafeAiLogFields {
  const output: SafeAiLogFields = {};
  for (const key of STRING_FIELDS) {
    const value = cleanString(input[key]);
    if (value !== undefined) output[key] = value;
  }
  if (typeof input.success === 'boolean') output.success = input.success;
  for (const key of NUMBER_FIELDS) {
    const value = cleanNonNegativeInteger(input[key]);
    if (value !== undefined) output[key] = value;
  }
  return output;
}

export type SafeAiLogSink = (fields: SafeAiLogFields) => void;

/**
 * Inactive in Phase 1. Phase 4 generation paths must use this helper instead
 * of logging prompts, model output, secrets, or raw tool payloads.
 */
export class SafeAiLogger {
  constructor(
    private readonly sink: SafeAiLogSink = () => undefined,
  ) {}

  log(input: Record<string, unknown>): SafeAiLogFields {
    const safe = sanitizeSafeAiLogFields(input);
    this.sink(safe);
    return safe;
  }
}
