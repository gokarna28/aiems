import { randomBytes, randomUUID } from 'node:crypto';
import {
  auditLogs,
  eq,
  member,
  organization,
  subscriptionPlans,
  subscriptions,
  type Database,
} from '@aiem/database';

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_DAYS = 30;

export function slugifyWorkspaceName(input: string): string {
  const normalized = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalized.length >= 2 ? normalized : 'workspace';
}

async function uniqueWorkspaceSlug(db: Database, base: string): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate =
      attempt === 0
        ? base
        : `${base.slice(0, 40)}-${randomBytes(3).toString('hex')}`;
    const existing = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.slug, candidate))
      .limit(1);
    if (existing.length === 0) return candidate;
  }
  return `${base.slice(0, 32)}-${Date.now().toString(36)}`;
}

export class FreePlanConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FreePlanConfigurationError';
  }
}

/**
 * Returns the configured active Free plan. Never falls back to a paid plan.
 */
export async function resolveFreePlanId(db: Database): Promise<string> {
  const rows = await db
    .select({
      id: subscriptionPlans.id,
      isActive: subscriptionPlans.isActive,
    })
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.code, 'free'))
    .limit(1);

  const plan = rows[0];
  if (!plan) {
    console.error(
      '[billing-config] Free subscription plan is missing. New signups are blocked.',
    );
    throw new FreePlanConfigurationError(
      'Free subscription plan is not configured.',
    );
  }
  if (!plan.isActive) {
    console.error(
      '[billing-config] Free subscription plan is inactive. New signups are blocked.',
    );
    throw new FreePlanConfigurationError(
      'Free subscription plan is inactive.',
    );
  }
  return plan.id;
}

export interface DefaultWorkspaceUser {
  id: string;
  name?: string | null;
  email: string;
}

/**
 * Creates a workspace and assigns the Free plan to a new merchant account.
 * Runs during signup so the merchant can enter the dashboard directly.
 */
export async function createDefaultWorkspace(
  db: Database,
  user: DefaultWorkspaceUser,
) {
  const displayName =
    user.name?.trim() || user.email.split('@')[0] || 'My workspace';
  const baseSlug = slugifyWorkspaceName(displayName);
  const slug = await uniqueWorkspaceSlug(db, baseSlug);
  const orgId = randomUUID();
  const memberId = randomUUID();
  const now = new Date();
  const periodEnd = new Date(now.getTime() + PERIOD_DAYS * DAY_MS);

  const planId = await resolveFreePlanId(db);

  await db.transaction(async (tx) => {
    await tx.insert(organization).values({
      id: orgId,
      name: displayName.slice(0, 100),
      slug,
    });

    await tx.insert(member).values({
      id: memberId,
      organizationId: orgId,
      userId: user.id,
      role: 'owner',
    });

    await tx.insert(subscriptions).values({
      organizationId: orgId,
      planId,
      status: 'active',
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    });

    await tx.insert(auditLogs).values({
      organizationId: orgId,
      actorType: 'user',
      actorUserId: user.id,
      action: 'organization.created',
      resourceType: 'organization',
      resourceId: orgId,
      metadataJson: { slug, source: 'signup', planAssigned: 'free' },
    });
  });

  return {
    id: orgId,
    name: displayName.slice(0, 100),
    slug,
    role: 'owner' as const,
  };
}
