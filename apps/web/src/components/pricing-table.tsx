'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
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
import {
  FALLBACK_PLANS,
  fetchPublicPlans,
  formatCount,
  formatFeature,
  formatPrice,
  formatStorage,
  type PublicPlan,
} from '@/lib/plans';

function planLimits(plan: PublicPlan): string[] {
  return [
    `${plan.limits.maxStores} ${plan.limits.maxStores === 1 ? 'store' : 'stores'}`,
    `${formatCount(plan.limits.monthlyAiUnits)} AI units / month`,
    `${formatCount(plan.limits.monthlyApiRequests)} API requests / month`,
    `${plan.limits.maxUsers} ${plan.limits.maxUsers === 1 ? 'user' : 'users'}`,
    `${formatStorage(plan.limits.storageMb)} storage`,
  ];
}

export function PricingTable() {
  const [plans, setPlans] = useState<PublicPlan[]>(FALLBACK_PLANS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchPublicPlans()
      .then((items) => {
        if (!cancelled) setPlans(items);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {plans.map((plan) => {
          const highlighted = plan.code === 'professional';
          return (
            <Card
              key={plan.code}
              className={cn(
                'flex flex-col bg-white',
                highlighted && 'border-slate-900 ring-1 ring-slate-900',
              )}
            >
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>{plan.name}</CardTitle>
                  {highlighted && <Badge>Most popular</Badge>}
                </div>
                <CardDescription>{plan.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col">
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-bold tracking-tight">
                    {formatPrice(plan.monthlyPriceCents)}
                  </span>
                  <span className="text-sm text-slate-500">/ month</span>
                </div>

                <ul className="mt-5 space-y-2">
                  {planLimits(plan).map((line) => (
                    <li
                      key={line}
                      className="flex items-center gap-2 text-sm text-slate-700"
                    >
                      <Check className="h-4 w-4 shrink-0 text-slate-400" />
                      {line}
                    </li>
                  ))}
                </ul>

                <div className="mt-4 border-t border-slate-200 pt-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Includes
                  </div>
                  <ul className="mt-2 space-y-2">
                    {plan.limits.features.map((feature) => (
                      <li
                        key={feature}
                        className="flex items-center gap-2 text-sm text-slate-700"
                      >
                        <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                        {formatFeature(feature)}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6 pt-2">
                  <Link href="/signup" className="block">
                    <Button
                      className="w-full"
                      variant={highlighted ? 'default' : 'outline'}
                    >
                      {plan.monthlyPriceCents === 0
                        ? 'Start free'
                        : 'Create account'}
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
      {loading && (
        <p className="mt-4 text-xs text-slate-500">Loading current plans...</p>
      )}
      <p className="mt-6 text-xs text-slate-500">
        Prices are in USD and billed monthly. Plan limits apply per workspace.
        You can change your plan at any time.
      </p>
    </div>
  );
}
