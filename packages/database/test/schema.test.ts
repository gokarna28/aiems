import { describe, expect, it } from 'vitest';
import { getTableName } from 'drizzle-orm';
import {
  actionProposals,
  alerts,
  announcements,
  auditLogs,
  integrationRequestNotes,
  integrationRequests,
  organization,
  platformSettings,
  storeCredentials,
  stores,
  subscriptionPlans,
  subscriptions,
  supportTicketNotes,
  supportTickets,
  usageRecords,
  user,
} from '../src/index.js';

describe('@aiem/database schema', () => {
  it('defines multi-tenant and super-admin core tables', () => {
    expect(getTableName(user)).toBe('user');
    expect(getTableName(organization)).toBe('organization');
    expect(getTableName(stores)).toBe('stores');
    expect(getTableName(storeCredentials)).toBe('store_credentials');
    expect(getTableName(alerts)).toBe('alerts');
    expect(getTableName(actionProposals)).toBe('action_proposals');
    expect(getTableName(auditLogs)).toBe('audit_logs');
    expect(getTableName(subscriptionPlans)).toBe('subscription_plans');
    expect(getTableName(subscriptions)).toBe('subscriptions');
    expect(getTableName(integrationRequests)).toBe('integration_requests');
    expect(getTableName(integrationRequestNotes)).toBe('integration_request_notes');
    expect(getTableName(supportTickets)).toBe('support_tickets');
    expect(getTableName(supportTicketNotes)).toBe('support_ticket_notes');
    expect(getTableName(usageRecords)).toBe('usage_records');
    expect(getTableName(announcements)).toBe('announcements');
    expect(getTableName(platformSettings)).toBe('platform_settings');
  });
});
