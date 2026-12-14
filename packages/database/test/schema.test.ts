import { describe, expect, it } from 'vitest';
import { getTableName } from 'drizzle-orm';
import {
  actionProposals,
  alerts,
  auditLogs,
  organization,
  storeCredentials,
  stores,
} from '../src/index.js';

describe('@aiem/database schema', () => {
  it('defines multi-tenant core tables', () => {
    expect(getTableName(organization)).toBe('organization');
    expect(getTableName(stores)).toBe('stores');
    expect(getTableName(storeCredentials)).toBe('store_credentials');
    expect(getTableName(alerts)).toBe('alerts');
    expect(getTableName(actionProposals)).toBe('action_proposals');
    expect(getTableName(auditLogs)).toBe('audit_logs');
  });
});
