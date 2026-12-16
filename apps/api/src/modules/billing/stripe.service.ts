import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import Stripe from 'stripe';
import type { ApiEnv } from '../../common/config';
import { API_ENV } from '../../common/infrastructure.module';

export interface StripePlanPriceInput {
  planCode: string;
  planName: string;
  amountCents: number;
}

export interface StripeCheckoutInput {
  organizationId: string;
  planCode: string;
  priceId: string;
  customerId: string;
  successUrl: string;
  cancelUrl: string;
}

export interface StripeInvoiceItem {
  id: string;
  number: string | null;
  status: string;
  totalCents: number;
  currency: string;
  createdAt: string;
  url: string | null;
}

@Injectable()
export class StripeService {
  private client: Stripe | null = null;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  isConfigured(): boolean {
    return Boolean(
      this.env.STRIPE_SECRET_KEY && this.env.STRIPE_WEBHOOK_SECRET,
    );
  }

  requireClient(): Stripe {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        'Online payment is not set up yet. Add Stripe keys to enable paid plans.',
      );
    }
    if (!this.client) {
      this.client = new Stripe(this.env.STRIPE_SECRET_KEY);
    }
    return this.client;
  }

  constructEvent(payload: Buffer, signature: string): Stripe.Event {
    const client = this.requireClient();
    try {
      return client.webhooks.constructEvent(
        payload,
        signature,
        this.env.STRIPE_WEBHOOK_SECRET,
      );
    } catch {
      throw new BadRequestException('Invalid Stripe webhook signature');
    }
  }

  async createCustomer(organizationId: string) {
    const client = this.requireClient();
    return client.customers.create({
      metadata: { organizationId },
    });
  }

  async createPlanPrice(input: StripePlanPriceInput): Promise<string> {
    const client = this.requireClient();
    const price = await client.prices.create({
      unit_amount: input.amountCents,
      currency: 'usd',
      recurring: { interval: 'month' },
      product_data: {
        name: `AIEM ${input.planName}`,
        metadata: { planCode: input.planCode },
      },
      metadata: { planCode: input.planCode },
    });
    return price.id;
  }

  async createCheckoutSession(input: StripeCheckoutInput): Promise<string> {
    const client = this.requireClient();
    const session = await client.checkout.sessions.create({
      mode: 'subscription',
      customer: input.customerId,
      line_items: [{ price: input.priceId, quantity: 1 }],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      client_reference_id: input.organizationId,
      metadata: {
        organizationId: input.organizationId,
        planCode: input.planCode,
      },
      subscription_data: {
        metadata: {
          organizationId: input.organizationId,
          planCode: input.planCode,
        },
      },
    });
    if (!session.url) {
      throw new BadRequestException('Stripe did not return a payment link.');
    }
    return session.url;
  }

  async retrieveSubscription(subscriptionId: string): Promise<Stripe.Subscription> {
    const client = this.requireClient();
    return client.subscriptions.retrieve(subscriptionId);
  }

  async updateSubscriptionPrice(
    subscriptionId: string,
    priceId: string,
    options: { anchorNow: boolean; planCode: string },
  ): Promise<Stripe.Subscription> {
    const client = this.requireClient();
    const subscription = await client.subscriptions.retrieve(subscriptionId);
    const item = subscription.items.data[0];
    if (!item) {
      throw new BadRequestException('Stripe subscription has no items.');
    }

    const params: Stripe.SubscriptionUpdateParams = {
      items: [{ id: item.id, price: priceId }],
      metadata: { planCode: options.planCode },
      cancel_at_period_end: false,
      proration_behavior: 'none',
    };
    if (options.anchorNow) {
      // Start a new period now and charge the full new price.
      params.billing_cycle_anchor = { type: 'now' };
      params.payment_behavior = 'error_if_incomplete';
    }
    return client.subscriptions.update(subscriptionId, params);
  }

  async setCancelAtPeriodEnd(
    subscriptionId: string,
    cancel: boolean,
  ): Promise<Stripe.Subscription> {
    const client = this.requireClient();
    return client.subscriptions.update(subscriptionId, {
      cancel_at_period_end: cancel,
    });
  }

  async cancelSubscriptionNow(subscriptionId: string): Promise<void> {
    const client = this.requireClient();
    await client.subscriptions.cancel(subscriptionId);
  }

  async listInvoices(customerId: string): Promise<StripeInvoiceItem[]> {
    const client = this.requireClient();
    const result = await client.invoices.list({
      customer: customerId,
      limit: 20,
    });
    return result.data.map((invoice) => ({
      id: invoice.id ?? '',
      number: invoice.number ?? null,
      status: invoice.status ?? 'unknown',
      totalCents: invoice.total ?? 0,
      currency: invoice.currency ?? 'usd',
      createdAt: new Date(invoice.created * 1000).toISOString(),
      url: invoice.hosted_invoice_url ?? invoice.invoice_pdf ?? null,
    }));
  }

  periodFromSubscription(
    subscription: Stripe.Subscription,
  ): { start: Date; end: Date } | null {
    const item = subscription.items.data[0] as
      | (Stripe.SubscriptionItem & {
          current_period_start?: number;
          current_period_end?: number;
        })
      | undefined;
    const legacy = subscription as unknown as {
      current_period_start?: number;
      current_period_end?: number;
    };
    const start = item?.current_period_start ?? legacy.current_period_start;
    const end = item?.current_period_end ?? legacy.current_period_end;
    if (typeof start !== 'number' || typeof end !== 'number') {
      return null;
    }
    return {
      start: new Date(start * 1000),
      end: new Date(end * 1000),
    };
  }
}
