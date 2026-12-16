import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type Stripe from 'stripe';
import {
  and,
  asc,
  auditLogs,
  desc,
  eq,
  gte,
  inArray,
  lte,
  sql,
  subscriptionPlans,
  subscriptions,
  usageRecords,
  type Database,
} from '@aiem/database';
import type {
  AuditActorType,
  PlanLimits,
  SubscriptionPlanCode,
  SubscriptionStatus,
  TenantContext,
} from '@aiem/types';
import type { ApiEnv } from '../../common/config';
import {
  API_ENV,
  DRIZZLE_DB,
} from '../../common/infrastructure.module';
import {
  StripeService,
  type StripeInvoiceItem,
} from './stripe.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_DAYS = 30;
const GRACE_DAYS = 7;
const MERCHANT_PLAN_CODES: SubscriptionPlanCode[] = [
  'free',
  'starter',
  'professional',
];
const BYTES_PER_MB = 1024 * 1024;

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY_MS);
}

interface PlanRow {
  id: string;
  code: SubscriptionPlanCode;
  name: string;
  description: string;
  monthlyPriceCents: number;
  stripePriceId: string | null;
  limitsJson: PlanLimits;
  isActive: boolean;
}

interface SubscriptionRow {
  id: string;
  organizationId: string;
  planId: string;
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  pendingPlanId: string | null;
  graceEndsAt: Date | null;
  cancelledAt: Date | null;
  planCode: SubscriptionPlanCode;
  planName: string;
  planDescription: string;
  planPriceCents: number;
  planLimits: PlanLimits;
}

export interface MerchantPlan {
  code: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  limits: PlanLimits;
}

export interface MerchantPendingPlan {
  code: string;
  name: string;
  monthlyPriceCents: number;
  effectiveAt: string;
}

export interface MerchantSubscription {
  id: string;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  pendingPlan: MerchantPendingPlan | null;
  plan: MerchantPlan;
}

export interface SubscriptionResponse {
  subscription: MerchantSubscription;
  plans: MerchantPlan[];
  paymentEnabled: boolean;
}

export interface CheckoutResponse {
  checkoutUrl: string;
}

export interface BillingUsageMetric {
  key: string;
  label: string;
  used: number;
  limit: number | null;
  unit: string;
  percent: number | null;
}

function stripeErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Stripe could not complete the request.';
}

function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const raw = invoice as unknown as {
    subscription?: string | { id: string } | null;
    parent?: {
      subscription_details?: {
        subscription?: string | { id: string } | null;
      } | null;
    } | null;
  };
  const value =
    raw.subscription ?? raw.parent?.subscription_details?.subscription ?? null;
  if (!value) return null;
  return typeof value === 'string' ? value : value.id;
}

@Injectable()
export class BillingService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly stripe: StripeService,
  ) {}

  private async writeAudit(input: {
    organizationId: string;
    actorType: AuditActorType;
    actorUserId?: string | null;
    action: string;
    resourceType: string;
    resourceId: string;
    metadata: Record<string, unknown>;
  }) {
    await this.db.insert(auditLogs).values({
      organizationId: input.organizationId,
      actorType: input.actorType,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      metadataJson: input.metadata,
    });
  }

  private async loadSubscription(
    organizationId: string,
  ): Promise<SubscriptionRow | null> {
    const rows = await this.db
      .select({
        id: subscriptions.id,
        organizationId: subscriptions.organizationId,
        planId: subscriptions.planId,
        status: subscriptions.status,
        trialEndsAt: subscriptions.trialEndsAt,
        currentPeriodStart: subscriptions.currentPeriodStart,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        stripeCustomerId: subscriptions.stripeCustomerId,
        stripeSubscriptionId: subscriptions.stripeSubscriptionId,
        pendingPlanId: subscriptions.pendingPlanId,
        graceEndsAt: subscriptions.graceEndsAt,
        cancelledAt: subscriptions.cancelledAt,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
        planDescription: subscriptionPlans.description,
        planPriceCents: subscriptionPlans.monthlyPriceCents,
        planLimits: subscriptionPlans.limitsJson,
      })
      .from(subscriptions)
      .innerJoin(
        subscriptionPlans,
        eq(subscriptions.planId, subscriptionPlans.id),
      )
      .where(eq(subscriptions.organizationId, organizationId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  private async getPlanByCode(code: string): Promise<PlanRow | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPlans)
      .where(
        and(
          eq(subscriptionPlans.code, code as SubscriptionPlanCode),
          eq(subscriptionPlans.isActive, true),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  private async getPlanById(id: string): Promise<PlanRow | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  private async getPlanByPriceId(priceId: string): Promise<PlanRow | null> {
    const rows = await this.db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.stripePriceId, priceId))
      .limit(1);
    return rows[0] ?? null;
  }

  private async ensureSubscription(
    organizationId: string,
  ): Promise<SubscriptionRow> {
    const existing = await this.loadSubscription(organizationId);
    if (!existing) {
      const freePlan = await this.getPlanByCode('free');
      let planId = freePlan?.id;
      if (!planId) {
        const fallback = await this.db
          .select({ id: subscriptionPlans.id })
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.isActive, true))
          .orderBy(asc(subscriptionPlans.monthlyPriceCents))
          .limit(1);
        planId = fallback[0]?.id;
      }
      if (!planId) {
        throw new NotFoundException('No subscription plan is available');
      }

      const now = new Date();
      await this.db.insert(subscriptions).values({
        organizationId,
        planId,
        status: 'active',
        currentPeriodStart: now,
        currentPeriodEnd: daysFromNow(PERIOD_DAYS),
      });

      const loaded = await this.loadSubscription(organizationId);
      if (!loaded) {
        throw new NotFoundException('Subscription not found');
      }
      return loaded;
    }

    // Failed payment and the grace period ran out: move back to the free plan.
    if (
      existing.status === 'past_due' &&
      existing.graceEndsAt &&
      existing.graceEndsAt.getTime() <= Date.now()
    ) {
      return this.downgradeToFree(existing, 'Payment grace period ended');
    }

    // A scheduled change with no Stripe subscription: apply it at period end.
    if (
      existing.pendingPlanId &&
      !existing.stripeSubscriptionId &&
      existing.currentPeriodEnd.getTime() <= Date.now()
    ) {
      const now = new Date();
      await this.db
        .update(subscriptions)
        .set({
          planId: existing.pendingPlanId,
          pendingPlanId: null,
          cancelledAt: null,
          currentPeriodStart: now,
          currentPeriodEnd: daysFromNow(PERIOD_DAYS),
          updatedAt: now,
        })
        .where(eq(subscriptions.id, existing.id));
      const reloaded = await this.loadSubscription(organizationId);
      if (reloaded) return reloaded;
    }

    return existing;
  }

  private serialize(
    row: SubscriptionRow,
    pendingPlan: PlanRow | null,
  ): MerchantSubscription {
    return {
      id: row.id,
      status: row.status,
      trialEndsAt: row.trialEndsAt?.toISOString() ?? null,
      currentPeriodStart: row.currentPeriodStart.toISOString(),
      currentPeriodEnd: row.currentPeriodEnd.toISOString(),
      cancelAtPeriodEnd: Boolean(row.pendingPlanId && row.cancelledAt),
      pendingPlan: pendingPlan
        ? {
            code: pendingPlan.code,
            name: pendingPlan.name,
            monthlyPriceCents: pendingPlan.monthlyPriceCents,
            effectiveAt: row.currentPeriodEnd.toISOString(),
          }
        : null,
      plan: {
        code: row.planCode,
        name: row.planName,
        description: row.planDescription,
        monthlyPriceCents: row.planPriceCents,
        limits: row.planLimits,
      },
    };
  }

  private async listMerchantPlans(): Promise<MerchantPlan[]> {
    const rows = await this.db
      .select({
        code: subscriptionPlans.code,
        name: subscriptionPlans.name,
        description: subscriptionPlans.description,
        monthlyPriceCents: subscriptionPlans.monthlyPriceCents,
        limits: subscriptionPlans.limitsJson,
      })
      .from(subscriptionPlans)
      .where(
        and(
          eq(subscriptionPlans.isActive, true),
          inArray(subscriptionPlans.code, MERCHANT_PLAN_CODES),
        ),
      )
      .orderBy(asc(subscriptionPlans.monthlyPriceCents));
    return rows;
  }

  async getSubscription(
    ctx: TenantContext,
  ): Promise<SubscriptionResponse> {
    const current = await this.ensureSubscription(ctx.organizationId);
    const [plans, pendingPlan] = await Promise.all([
      this.listMerchantPlans(),
      current.pendingPlanId
        ? this.getPlanById(current.pendingPlanId)
        : Promise.resolve(null),
    ]);
    return {
      subscription: this.serialize(current, pendingPlan),
      plans,
      paymentEnabled: this.stripe.isConfigured(),
    };
  }

  private async ensureStripePriceId(plan: PlanRow): Promise<string> {
    if (plan.stripePriceId) return plan.stripePriceId;
    if (plan.monthlyPriceCents <= 0) {
      throw new BadRequestException('The free plan has no payment price.');
    }
    const priceId = await this.stripe.createPlanPrice({
      planCode: plan.code,
      planName: plan.name,
      amountCents: plan.monthlyPriceCents,
    });
    await this.db
      .update(subscriptionPlans)
      .set({ stripePriceId: priceId, updatedAt: new Date() })
      .where(eq(subscriptionPlans.id, plan.id));
    return priceId;
  }

  private async startCheckout(
    ctx: TenantContext,
    current: SubscriptionRow,
    targetPlan: PlanRow,
  ): Promise<CheckoutResponse> {
    this.stripe.requireClient();
    const priceId = await this.ensureStripePriceId(targetPlan);

    let customerId = current.stripeCustomerId;
    if (!customerId) {
      const customer = await this.stripe.createCustomer(ctx.organizationId);
      customerId = customer.id;
      await this.db
        .update(subscriptions)
        .set({ stripeCustomerId: customerId, updatedAt: new Date() })
        .where(eq(subscriptions.id, current.id));
    }

    const webUrl = this.env.WEB_URL.replace(/\/$/, '');
    const checkoutUrl = await this.stripe.createCheckoutSession({
      organizationId: ctx.organizationId,
      planCode: targetPlan.code,
      priceId,
      customerId,
      successUrl: `${webUrl}/subscription?checkout=success`,
      cancelUrl: `${webUrl}/subscription?checkout=cancelled`,
    });
    return { checkoutUrl };
  }

  private async scheduleChange(
    ctx: TenantContext,
    current: SubscriptionRow,
    targetPlan: PlanRow,
  ): Promise<SubscriptionResponse> {
    const previousPendingId = current.pendingPlanId;
    const previousCancelledAt = current.cancelledAt;
    const now = new Date();
    const toFree = targetPlan.monthlyPriceCents <= 0;

    // Store the pending change first so webhooks that arrive during the Stripe
    // call do not apply it early.
    await this.db
      .update(subscriptions)
      .set({
        pendingPlanId: targetPlan.id,
        cancelledAt: toFree ? now : null,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, current.id));

    try {
      this.stripe.requireClient();
      if (toFree) {
        if (current.stripeSubscriptionId) {
          await this.stripe.setCancelAtPeriodEnd(
            current.stripeSubscriptionId,
            true,
          );
        }
      } else if (current.stripeSubscriptionId) {
        const priceId = await this.ensureStripePriceId(targetPlan);
        await this.stripe.updateSubscriptionPrice(
          current.stripeSubscriptionId,
          priceId,
          { anchorNow: false, planCode: targetPlan.code },
        );
      }
    } catch (error) {
      await this.db
        .update(subscriptions)
        .set({
          pendingPlanId: previousPendingId,
          cancelledAt: previousCancelledAt,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, current.id));
      throw new BadRequestException(stripeErrorMessage(error));
    }

    await this.writeAudit({
      organizationId: ctx.organizationId,
      actorType: 'user',
      actorUserId: ctx.userId,
      action: 'subscription.plan_scheduled',
      resourceType: 'subscription',
      resourceId: current.id,
      metadata: {
        previousPlan: current.planCode,
        nextPlan: targetPlan.code,
        effectiveAt: current.currentPeriodEnd.toISOString(),
      },
    });

    return this.getSubscription(ctx);
  }

  async changePlan(
    ctx: TenantContext,
    planCode: unknown,
  ): Promise<SubscriptionResponse | CheckoutResponse> {
    const code =
      typeof planCode === 'string'
        ? MERCHANT_PLAN_CODES.find((item) => item === planCode)
        : undefined;
    if (!code) {
      throw new BadRequestException('Unknown plan');
    }
    const targetPlan = await this.getPlanByCode(code);
    if (!targetPlan) {
      throw new BadRequestException('Plan is not available');
    }

    const current = await this.ensureSubscription(ctx.organizationId);
    if (current.planCode === targetPlan.code) {
      throw new BadRequestException('You are already on this plan.');
    }
    if (current.pendingPlanId === targetPlan.id) {
      throw new BadRequestException(
        'A change to this plan is already scheduled.',
      );
    }

    const currentPrice = current.planPriceCents;
    const targetPrice = targetPlan.monthlyPriceCents;
    const hasStripeSubscription = Boolean(current.stripeSubscriptionId);

    // Paid plan without a Stripe subscription (e.g. assigned by an admin), or
    // free plan: start a Stripe Checkout session for the full price.
    if (targetPrice > 0 && (currentPrice === 0 || !hasStripeSubscription)) {
      return this.startCheckout(ctx, current, targetPlan);
    }

    if (targetPrice > currentPrice) {
      // Upgrade: charge the full new price now and start a new period.
      this.stripe.requireClient();
      const priceId = await this.ensureStripePriceId(targetPlan);
      let updated: Stripe.Subscription;
      try {
        updated = await this.stripe.updateSubscriptionPrice(
          current.stripeSubscriptionId!,
          priceId,
          { anchorNow: true, planCode: targetPlan.code },
        );
      } catch (error) {
        throw new BadRequestException(stripeErrorMessage(error));
      }
      await this.syncFromStripeSubscription(ctx.organizationId, updated, {
        planCode: targetPlan.code,
        plan: targetPlan,
      });
      return this.getSubscription(ctx);
    }

    // Downgrade (to a cheaper paid plan or to Free): apply at period end.
    return this.scheduleChange(ctx, current, targetPlan);
  }

  async cancelSubscription(
    ctx: TenantContext,
  ): Promise<SubscriptionResponse | CheckoutResponse> {
    return this.changePlan(ctx, 'free');
  }

  private async syncFromStripeSubscription(
    organizationId: string,
    stripeSub: Stripe.Subscription,
    options: { planCode?: string | null; plan?: PlanRow | null } = {},
  ): Promise<void> {
    const current = await this.ensureSubscription(organizationId);
    const priceId = stripeSub.items.data[0]?.price?.id ?? null;
    let planFromPrice = priceId ? await this.getPlanByPriceId(priceId) : null;
    if (!planFromPrice && options.plan) planFromPrice = options.plan;
    const metadataPlanCode = options.planCode ?? stripeSub.metadata?.planCode;
    if (!planFromPrice && metadataPlanCode) {
      planFromPrice = await this.getPlanByCode(metadataPlanCode);
    }

    if (stripeSub.status === 'canceled') {
      await this.applyCancellation(organizationId, stripeSub);
      return;
    }
    if (stripeSub.status === 'incomplete_expired') {
      await this.downgradeToFree(current, 'Stripe subscription expired');
      return;
    }

    const period = this.stripe.periodFromSubscription(stripeSub);
    const periodChanged = period
      ? period.start.getTime() > current.currentPeriodStart.getTime() + 1000
      : false;
    const pendingPlan = current.pendingPlanId
      ? await this.getPlanById(current.pendingPlanId)
      : null;

    let nextPlanId = current.planId;
    let nextPendingId: string | null = current.pendingPlanId;
    let nextCancelledAt: Date | null = current.cancelledAt;

    if (pendingPlan) {
      if (periodChanged) {
        if (planFromPrice && planFromPrice.id !== pendingPlan.id) {
          nextPlanId = planFromPrice.id;
        } else {
          nextPlanId = pendingPlan.id;
        }
        nextPendingId = null;
        nextCancelledAt = null;
      } else if (
        planFromPrice &&
        planFromPrice.id !== pendingPlan.id &&
        planFromPrice.id !== current.planId
      ) {
        // A new plan was chosen before the pending change took effect.
        nextPlanId = planFromPrice.id;
        nextPendingId = null;
        nextCancelledAt = null;
      }
      // Otherwise keep the current plan and the pending change.
    } else if (planFromPrice) {
      nextPlanId = planFromPrice.id;
    }

    let status: SubscriptionStatus = 'active';
    if (stripeSub.status === 'past_due' || stripeSub.status === 'unpaid') {
      status = 'past_due';
    }

    const now = new Date();
    const customerId =
      typeof stripeSub.customer === 'string'
        ? stripeSub.customer
        : stripeSub.customer.id;

    await this.db
      .update(subscriptions)
      .set({
        planId: nextPlanId,
        status,
        stripeCustomerId: customerId,
        stripeSubscriptionId: stripeSub.id,
        pendingPlanId: nextPendingId,
        cancelledAt:
          nextCancelledAt ?? (stripeSub.cancel_at_period_end ? now : null),
        graceEndsAt: status === 'past_due' ? current.graceEndsAt : null,
        currentPeriodStart: period?.start ?? current.currentPeriodStart,
        currentPeriodEnd: period?.end ?? current.currentPeriodEnd,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, current.id));

    if (nextPlanId !== current.planId) {
      const nextPlan = await this.getPlanById(nextPlanId);
      await this.writeAudit({
        organizationId,
        actorType: 'system',
        action: 'subscription.plan_changed',
        resourceType: 'subscription',
        resourceId: current.id,
        metadata: {
          previousPlan: current.planCode,
          nextPlan: nextPlan?.code ?? nextPlanId,
          source: 'stripe',
        },
      });
    }
  }

  private async applyCancellation(
    organizationId: string,
    stripeSub: Stripe.Subscription,
  ): Promise<void> {
    const current = await this.ensureSubscription(organizationId);
    if (current.planCode === 'free' && !current.stripeSubscriptionId) {
      return;
    }
    const freePlan = await this.getPlanByCode('free');
    if (!freePlan) {
      throw new NotFoundException('Free plan is not available');
    }
    const now = new Date();
    await this.db
      .update(subscriptions)
      .set({
        planId: freePlan.id,
        status: 'active',
        stripeSubscriptionId: null,
        pendingPlanId: null,
        graceEndsAt: null,
        cancelledAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: daysFromNow(PERIOD_DAYS),
        updatedAt: now,
      })
      .where(eq(subscriptions.id, current.id));

    await this.writeAudit({
      organizationId,
      actorType: 'system',
      action: 'subscription.cancelled',
      resourceType: 'subscription',
      resourceId: current.id,
      metadata: {
        previousPlan: current.planCode,
        nextPlan: freePlan.code,
        stripeSubscriptionId: stripeSub.id,
        source: 'stripe',
      },
    });
  }

  private async downgradeToFree(
    row: SubscriptionRow,
    reason: string,
  ): Promise<SubscriptionRow> {
    const freePlan = await this.getPlanByCode('free');
    if (!freePlan) {
      throw new NotFoundException('Free plan is not available');
    }
    if (row.stripeSubscriptionId && this.stripe.isConfigured()) {
      try {
        await this.stripe.cancelSubscriptionNow(row.stripeSubscriptionId);
      } catch {
        // Stripe may already have cancelled the subscription.
      }
    }
    const now = new Date();
    await this.db
      .update(subscriptions)
      .set({
        planId: freePlan.id,
        status: 'active',
        stripeSubscriptionId: null,
        pendingPlanId: null,
        graceEndsAt: null,
        cancelledAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: daysFromNow(PERIOD_DAYS),
        updatedAt: now,
      })
      .where(eq(subscriptions.id, row.id));

    await this.writeAudit({
      organizationId: row.organizationId,
      actorType: 'system',
      action: 'subscription.cancelled',
      resourceType: 'subscription',
      resourceId: row.id,
      metadata: {
        previousPlan: row.planCode,
        nextPlan: freePlan.code,
        reason,
      },
    });

    const reloaded = await this.loadSubscription(row.organizationId);
    if (!reloaded) {
      throw new NotFoundException('Subscription not found');
    }
    return reloaded;
  }

  private async markPastDue(
    stripeSubscriptionId: string | null,
    stripeCustomerId: string | null,
  ): Promise<void> {
    if (!stripeSubscriptionId && !stripeCustomerId) return;
    const rows = await this.db
      .select()
      .from(subscriptions)
      .where(
        stripeSubscriptionId
          ? eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId)
          : eq(subscriptions.stripeCustomerId, stripeCustomerId!),
      )
      .limit(1);
    const row = rows[0];
    if (!row) return;
    const now = new Date();
    await this.db
      .update(subscriptions)
      .set({
        status: 'past_due',
        graceEndsAt:
          row.graceEndsAt ?? new Date(now.getTime() + GRACE_DAYS * DAY_MS),
        updatedAt: now,
      })
      .where(eq(subscriptions.id, row.id));

    await this.writeAudit({
      organizationId: row.organizationId,
      actorType: 'system',
      action: 'subscription.payment_failed',
      resourceType: 'subscription',
      resourceId: row.id,
      metadata: {
        stripeSubscriptionId,
        graceEndsAt: (
          row.graceEndsAt ?? new Date(now.getTime() + GRACE_DAYS * DAY_MS)
        ).toISOString(),
      },
    });
  }

  private async findOrganizationByStripe(
    stripeSubscriptionId: string | null,
    stripeCustomerId: string | null,
  ): Promise<string | null> {
    if (stripeSubscriptionId) {
      const rows = await this.db
        .select({ organizationId: subscriptions.organizationId })
        .from(subscriptions)
        .where(eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId))
        .limit(1);
      if (rows[0]) return rows[0].organizationId;
    }
    if (stripeCustomerId) {
      const rows = await this.db
        .select({ organizationId: subscriptions.organizationId })
        .from(subscriptions)
        .where(eq(subscriptions.stripeCustomerId, stripeCustomerId))
        .limit(1);
      if (rows[0]) return rows[0].organizationId;
    }
    return null;
  }

  async handleStripeWebhook(
    payload: Buffer,
    signature: string,
  ): Promise<{ received: true }> {
    const event = this.stripe.constructEvent(payload, signature);

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const organizationId =
          session.metadata?.organizationId ?? session.client_reference_id;
        const subscriptionValue = session.subscription;
        const subscriptionId =
          typeof subscriptionValue === 'string'
            ? subscriptionValue
            : subscriptionValue?.id ?? null;
        if (organizationId && subscriptionId) {
          const stripeSub =
            await this.stripe.retrieveSubscription(subscriptionId);
          await this.syncFromStripeSubscription(organizationId, stripeSub, {
            planCode: session.metadata?.planCode ?? null,
          });
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const stripeSub = event.data.object;
        const customerId =
          typeof stripeSub.customer === 'string'
            ? stripeSub.customer
            : stripeSub.customer.id;
        const organizationId =
          stripeSub.metadata?.organizationId ??
          (await this.findOrganizationByStripe(stripeSub.id, customerId));
        if (organizationId) {
          await this.syncFromStripeSubscription(organizationId, stripeSub);
        }
        break;
      }
      case 'customer.subscription.deleted': {
        const stripeSub = event.data.object;
        const customerId =
          typeof stripeSub.customer === 'string'
            ? stripeSub.customer
            : stripeSub.customer.id;
        const organizationId =
          stripeSub.metadata?.organizationId ??
          (await this.findOrganizationByStripe(stripeSub.id, customerId));
        if (organizationId) {
          await this.applyCancellation(organizationId, stripeSub);
        }
        break;
      }
      case 'invoice.paid': {
        const invoice = event.data.object;
        const subscriptionId = invoiceSubscriptionId(invoice);
        if (subscriptionId) {
          const orgId = await this.findOrganizationByStripe(
            subscriptionId,
            null,
          );
          if (orgId) {
            const stripeSub =
              await this.stripe.retrieveSubscription(subscriptionId);
            await this.syncFromStripeSubscription(orgId, stripeSub);
          }
        }
        break;
      }
      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        const customerId =
          typeof invoice.customer === 'string'
            ? invoice.customer
            : invoice.customer?.id ?? null;
        await this.markPastDue(invoiceSubscriptionId(invoice), customerId);
        break;
      }
      default:
        break;
    }

    return { received: true };
  }

  async getInvoices(ctx: TenantContext): Promise<{
    items: StripeInvoiceItem[];
    paymentEnabled: boolean;
  }> {
    const current = await this.ensureSubscription(ctx.organizationId);
    const paymentEnabled = this.stripe.isConfigured();
    if (!paymentEnabled || !current.stripeCustomerId) {
      return { items: [], paymentEnabled };
    }
    const items = await this.stripe.listInvoices(current.stripeCustomerId);
    return { items, paymentEnabled };
  }

  async getUsage(ctx: TenantContext) {
    const current = await this.ensureSubscription(ctx.organizationId);
    const periodStart = current.currentPeriodStart;
    const periodEnd = current.currentPeriodEnd;

    const totalsRows = await this.db
      .select({
        apiRequests: sql<number>`coalesce(sum(${usageRecords.apiRequests}), 0)::int`,
        aiRequests: sql<number>`coalesce(sum(${usageRecords.aiRequests}), 0)::int`,
        aiTokens: sql<number>`coalesce(sum(${usageRecords.aiTokens}), 0)::int`,
        workerJobs: sql<number>`coalesce(sum(${usageRecords.workerJobs}), 0)::int`,
        webhookEvents: sql<number>`coalesce(sum(${usageRecords.webhookEvents}), 0)::int`,
        storageBytes: sql<number>`coalesce(sum(${usageRecords.storageBytes}), 0)::bigint`,
      })
      .from(usageRecords)
      .where(
        and(
          eq(usageRecords.organizationId, ctx.organizationId),
          gte(usageRecords.periodDate, periodStart),
          lte(usageRecords.periodDate, periodEnd),
        ),
      );

    const raw = totalsRows[0];
    const totals = {
      apiRequests: Number(raw?.apiRequests ?? 0),
      aiRequests: Number(raw?.aiRequests ?? 0),
      aiTokens: Number(raw?.aiTokens ?? 0),
      workerJobs: Number(raw?.workerJobs ?? 0),
      webhookEvents: Number(raw?.webhookEvents ?? 0),
      storageBytes: Number(raw?.storageBytes ?? 0),
    };
    const storageMb =
      Math.round((totals.storageBytes / BYTES_PER_MB) * 10) / 10;

    const limits = current.planLimits;
    const metric = (
      key: string,
      label: string,
      used: number,
      limit: number | null,
      unit: string,
    ): BillingUsageMetric => ({
      key,
      label,
      used,
      limit,
      unit,
      percent:
        limit && limit > 0
          ? Math.min(999, Math.round((used / limit) * 100))
          : null,
    });

    const metrics: BillingUsageMetric[] = [
      metric(
        'apiRequests',
        'API requests',
        totals.apiRequests,
        limits.monthlyApiRequests,
        'requests',
      ),
      metric(
        'aiUnits',
        'AI units',
        totals.aiRequests,
        limits.monthlyAiUnits,
        'units',
      ),
      metric('storage', 'Storage', storageMb, limits.storageMb, 'MB'),
      metric(
        'webhookEvents',
        'Webhook events',
        totals.webhookEvents,
        null,
        'events',
      ),
      metric(
        'workerJobs',
        'Background jobs',
        totals.workerJobs,
        null,
        'jobs',
      ),
      metric('aiTokens', 'AI tokens', totals.aiTokens, null, 'tokens'),
    ];

    return {
      period: {
        start: periodStart.toISOString(),
        end: periodEnd.toISOString(),
      },
      plan: {
        code: current.planCode,
        name: current.planName,
        monthlyPriceCents: current.planPriceCents,
      },
      subscriptionStatus: current.status,
      metrics,
      spending: {
        currency: 'USD',
        interval: 'month',
        planAmountCents: current.planPriceCents,
        estimatedTotalCents: current.planPriceCents,
        nextBillingDate: periodEnd.toISOString(),
        paymentEnabled: this.stripe.isConfigured(),
      },
    };
  }
}
