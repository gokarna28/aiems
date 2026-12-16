'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
} from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { apiFetch } from '@/lib/api-client';
import {
  formatCount,
  formatFeature,
  formatPrice,
  formatStorage,
  type PublicPlan,
} from '@/lib/plans';
import {
  formatDate,
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface PendingPlan {
  code: string;
  name: string;
  monthlyPriceCents: number;
  effectiveAt: string;
}

interface SubscriptionResponse {
  subscription: {
    id: string;
    status: string;
    trialEndsAt: string | null;
    currentPeriodStart: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
    pendingPlan: PendingPlan | null;
    plan: PublicPlan;
  };
  plans: PublicPlan[];
  paymentEnabled: boolean;
}

interface ChangePlanResponse extends SubscriptionResponse {
  checkoutUrl?: string;
}

function PlanLimitsList({ plan }: { plan: PublicPlan }) {
  const limits = plan.limits;
  return (
    <ul className="space-y-1 text-xs text-slate-600">
      <li>{formatCount(limits.maxStores)} store(s)</li>
      <li>{formatCount(limits.maxUsers)} user(s)</li>
      <li>{formatCount(limits.monthlyAiUnits)} AI units / month</li>
      <li>{formatCount(limits.monthlyApiRequests)} API requests / month</li>
      <li>{formatStorage(limits.storageMb)} storage</li>
    </ul>
  );
}

function SubscriptionContent({
  orgId,
  onPlanChanged,
}: {
  orgId: string;
  onPlanChanged: () => void;
}) {
  const [data, setData] = useState<SubscriptionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<SubscriptionResponse>('/api/v1/billing/subscription', {
      organizationId: orgId,
    })
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error ? err.message : 'Failed to load subscription',
        );
      })
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('checkout');
    if (!outcome) return;
    if (outcome === 'success') {
      const noticeTimer = window.setTimeout(() => {
        setNotice('Payment received. Your plan will update here in a moment.');
      }, 0);
      const timer = window.setTimeout(() => {
        load();
        onPlanChanged();
      }, 2500);
      window.history.replaceState({}, '', '/subscription');
      return () => {
        window.clearTimeout(noticeTimer);
        window.clearTimeout(timer);
      };
    }
    if (outcome === 'cancelled') {
      const noticeTimer = window.setTimeout(() => {
        setNotice('Payment cancelled. Your plan did not change.');
      }, 0);
      window.history.replaceState({}, '', '/subscription');
      return () => window.clearTimeout(noticeTimer);
    }
  }, [load, onPlanChanged]);

  const changePlan = async (planCode: string, planName: string) => {
    setWorking(planCode);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<ChangePlanResponse>(
        '/api/v1/billing/subscription/change',
        {
          method: 'POST',
          organizationId: orgId,
          body: JSON.stringify({ planCode }),
        },
      );
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
        return;
      }
      setData(res);
      if (res.subscription.pendingPlan) {
        setNotice(
          `Your plan will change to ${planName} on ${formatDate(
            res.subscription.pendingPlan.effectiveAt,
          )}.`,
        );
      } else {
        setNotice(`Your plan is now ${planName}.`);
      }
      onPlanChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change plan');
    } finally {
      setWorking(null);
    }
  };

  const cancelSubscription = async () => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        'Cancel your subscription? Your plan stays active until the end of the current period.',
      )
    ) {
      return;
    }
    setWorking('cancel');
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<SubscriptionResponse>(
        '/api/v1/billing/subscription/cancel',
        {
          method: 'POST',
          organizationId: orgId,
        },
      );
      setData(res);
      setNotice(
        `Your subscription is cancelled. Your plan stays active until ${formatDate(
          res.subscription.currentPeriodEnd,
        )}.`,
      );
      onPlanChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to cancel subscription',
      );
    } finally {
      setWorking(null);
    }
  };

  if (loading && !data) {
    return <p className="text-sm text-slate-500">Loading subscription...</p>;
  }

  const current = data?.subscription ?? null;
  const paymentEnabled = data?.paymentEnabled ?? false;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Subscription</h1>
        <p className="text-sm text-slate-500">
          See your current plan and choose another plan.
        </p>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}
      {notice && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="pt-5 text-sm text-emerald-700">
            {notice}
          </CardContent>
        </Card>
      )}

      {current && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardDescription>Current plan</CardDescription>
              <CardTitle className="mt-1 text-xl">{current.plan.name}</CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {current.cancelAtPeriodEnd && (
                <Badge variant="destructive">Cancels at period end</Badge>
              )}
              <Badge variant={statusVariant(current.status)}>
                {prettyLabel(current.status)}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div>
              <div className="text-xs text-slate-500">Price</div>
              <div className="text-lg font-semibold">
                {formatPrice(current.plan.monthlyPriceCents)}
                <span className="text-xs font-normal text-slate-500">
                  {' '}
                  / month
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Renews on</div>
              <div className="text-sm font-medium">
                {formatDateTime(current.currentPeriodEnd)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Included</div>
              <PlanLimitsList plan={current.plan} />
            </div>
          </CardContent>
          {(current.pendingPlan ||
            (current.plan.monthlyPriceCents > 0 &&
              !current.pendingPlan)) && (
            <CardContent className="border-t border-slate-100 pt-4 text-sm text-slate-600">
              {current.pendingPlan ? (
                <p>
                  {current.pendingPlan.monthlyPriceCents === 0
                    ? `Your subscription ends on ${formatDate(
                        current.pendingPlan.effectiveAt,
                      )} and your plan moves to ${current.pendingPlan.name}.`
                    : `On ${formatDate(
                        current.pendingPlan.effectiveAt,
                      )}, your plan changes to ${current.pendingPlan.name}.`}
                </p>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={working !== null}
                  onClick={cancelSubscription}
                >
                  {working === 'cancel'
                    ? 'Cancelling...'
                    : 'Cancel subscription'}
                </Button>
              )}
            </CardContent>
          )}
        </Card>
      )}

      <div>
        <h2 className="text-lg font-semibold">Plans</h2>
        <p className="text-sm text-slate-500">
          New accounts start on the Free plan. You can move to Starter or
          Professional at any time.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {(data?.plans ?? []).map((plan) => {
          const isCurrent = current?.plan.code === plan.code;
          const currentPrice = current?.plan.monthlyPriceCents ?? 0;
          const isUpgrade = plan.monthlyPriceCents > currentPrice;
          const needsPayment = plan.monthlyPriceCents > 0 && !paymentEnabled;
          const isPending = current?.pendingPlan?.code === plan.code;
          const isDowngrade = plan.monthlyPriceCents < currentPrice;
          return (
            <Card
              key={plan.code}
              className={cn(isCurrent && 'border-slate-900 ring-1 ring-slate-900')}
            >
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>{plan.name}</CardTitle>
                  {isCurrent && <Badge>Current plan</Badge>}
                  {isPending && <Badge variant="warning">Scheduled</Badge>}
                </div>
                <div className="text-2xl font-bold">
                  {formatPrice(plan.monthlyPriceCents)}
                  <span className="text-xs font-normal text-slate-500">
                    {' '}
                    / month
                  </span>
                </div>
                <CardDescription>{plan.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <PlanLimitsList plan={plan} />
                <ul className="space-y-1 text-xs text-slate-600">
                  {plan.limits.features.map((feature) => (
                    <li key={feature}>· {formatFeature(feature)}</li>
                  ))}
                </ul>
                {isCurrent ? (
                  <Button variant="outline" className="w-full" disabled>
                    Current plan
                  </Button>
                ) : isPending && current?.pendingPlan ? (
                  <Button variant="outline" className="w-full" disabled>
                    Scheduled for {formatDate(current.pendingPlan.effectiveAt)}
                  </Button>
                ) : (
                  <>
                    <Button
                      variant={isUpgrade ? 'default' : 'outline'}
                      className="w-full"
                      disabled={working !== null || needsPayment}
                      onClick={() => changePlan(plan.code, plan.name)}
                    >
                      {working === plan.code
                        ? 'Updating...'
                        : isUpgrade
                          ? 'Upgrade'
                          : plan.monthlyPriceCents === 0
                            ? 'Cancel at period end'
                            : 'Switch to this plan'}
                    </Button>
                    {isDowngrade && current && (
                      <p className="text-xs text-slate-500">
                        Starts on {formatDate(current.currentPeriodEnd)}.
                      </p>
                    )}
                    {needsPayment && (
                      <p className="text-xs text-slate-500">
                        Online payment is not set up yet.
                      </p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardContent className="space-y-2 pt-5 text-sm text-slate-600">
          {paymentEnabled ? (
            <p>
              Payments are handled by Stripe. Your card data never reaches our
              servers. Upgrades charge the full new price now and start a new
              30-day period. Downgrades start at the end of the current period.
              A failed payment moves your plan to Past due, then back to Free
              after 7 days.
            </p>
          ) : (
            <p>
              Online payment is not set up yet. Paid plan changes are off until
              the Stripe keys are added.
            </p>
          )}
          <p>
            See your usage, plan cost, and invoices on the{' '}
            <Link href="/billing" className="font-medium text-slate-900 underline">
              Billing
            </Link>{' '}
            page.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function SubscriptionPage() {
  return (
    <DashboardShell>
      {({ activeOrg, refreshSummary }) => (
        <SubscriptionContent
          orgId={activeOrg.id}
          onPlanChanged={refreshSummary}
        />
      )}
    </DashboardShell>
  );
}
