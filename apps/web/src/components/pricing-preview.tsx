'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import {
  FALLBACK_PLANS,
  fetchPublicPlans,
  formatFeature,
  formatPrice,
  type PublicPlan,
} from '@/lib/plans';

const PREVIEW_CODES = ['free', 'professional', 'enterprise'];

export function PricingPreview() {
  const [plans, setPlans] = useState<PublicPlan[]>(FALLBACK_PLANS);

  useEffect(() => {
    let cancelled = false;
    fetchPublicPlans().then((items) => {
      if (!cancelled) setPlans(items);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const picked = PREVIEW_CODES.map((code) =>
    plans.find((plan) => plan.code === code),
  ).filter((plan): plan is PublicPlan => Boolean(plan));
  const preview = picked.length > 0 ? picked : plans.slice(0, 3);

  return (
    <section className="border-y border-slate-200 bg-slate-50">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight">
            Simple pricing for every stage
          </h2>
          <p className="mt-2 text-slate-600">
            Start free. Move up when you add stores or need more AI units.
          </p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {preview.map((plan) => (
            <Card key={plan.code} className="bg-white">
              <CardHeader>
                <CardTitle>{plan.name}</CardTitle>
                <CardDescription>{plan.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-bold tracking-tight">
                    {formatPrice(plan.monthlyPriceCents)}
                  </span>
                  <span className="text-sm text-slate-500">/ month</span>
                </div>
                <ul className="mt-4 space-y-1.5">
                  {plan.limits.features.slice(0, 3).map((feature) => (
                    <li
                      key={feature}
                      className="flex items-center gap-2 text-sm text-slate-600"
                    >
                      <Check className="h-4 w-4 text-emerald-600" />
                      {formatFeature(feature)}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="mt-6">
          <Link href="/pricing">
            <Button variant="outline">Compare all plans</Button>
          </Link>
        </div>
      </div>
    </section>
  );
}
