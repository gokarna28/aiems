import { generatePairingCode, hashPairingCode } from '@aiem/auth/credentials';

export const PAIRING_CODE_TTL_MINUTES = 15;
const PAIRING_CODE_TTL_MS = PAIRING_CODE_TTL_MINUTES * 60 * 1000;

export interface GeneratedPairingCode {
  code: string;
  codeHash: string;
  expiresAt: Date;
}

export function createPairingCode(now: Date = new Date()): GeneratedPairingCode {
  const code = generatePairingCode();
  return {
    code,
    codeHash: hashPairingCode(code),
    expiresAt: new Date(now.getTime() + PAIRING_CODE_TTL_MS),
  };
}

export interface PairingCodeRowLike {
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
}

export type PairingSummaryStatus =
  | 'active'
  | 'expired'
  | 'used'
  | 'invalidated'
  | 'none';

export interface PairingSummary {
  status: PairingSummaryStatus;
  expiresAt: string | null;
}

export function summarizePairing(
  row: PairingCodeRowLike | undefined,
  now: Date = new Date(),
): PairingSummary {
  if (!row) {
    return { status: 'none', expiresAt: null };
  }
  if (row.consumedAt) {
    return { status: 'used', expiresAt: row.expiresAt.toISOString() };
  }
  if (row.invalidatedAt) {
    return { status: 'invalidated', expiresAt: row.expiresAt.toISOString() };
  }
  if (row.expiresAt.getTime() <= now.getTime()) {
    return { status: 'expired', expiresAt: row.expiresAt.toISOString() };
  }
  return { status: 'active', expiresAt: row.expiresAt.toISOString() };
}
