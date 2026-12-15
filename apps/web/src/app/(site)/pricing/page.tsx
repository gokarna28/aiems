import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@aiem/ui';
import { PricingTable } from '@/components/pricing-table';

export const metadata: Metadata = {
  title: 'Pricing — AIEM',
  description:
    'Compare AIEM plans: store limits, AI units, users, and included features.',
};

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-16">
      <div className="max-w-2xl">
        <h1 className="text-4xl font-bold tracking-tight md:text-5xl">
          Pricing that grows with your stores
        </h1>
        <p className="mt-4 text-lg text-slate-600">
          Start free and add stores or AI units when you need them. No hidden
          fees. Change your plan at any time.
        </p>
      </div>

      <div className="mt-10">
        <PricingTable />
      </div>

      <div className="mt-16 grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 p-5">
          <h3 className="font-semibold">What counts as an AI unit?</h3>
          <p className="mt-2 text-sm text-slate-600">
            One AI unit is one request to the AI assistant. Dashboard views,
            alerts, and webhook events do not use AI units.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 p-5">
          <h3 className="font-semibold">Can I try before I pay?</h3>
          <p className="mt-2 text-sm text-slate-600">
            Yes. The Free Sandbox plan costs $0. Connect one store and test the
            dashboard, alerts, and daily digest.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 p-5">
          <h3 className="font-semibold">Need a custom plan?</h3>
          <p className="mt-2 text-sm text-slate-600">
            Enterprise includes custom limits, a dedicated onboarding path, and
            priority support. Contact us from your workspace settings.
          </p>
        </div>
      </div>

      <div className="mt-12 rounded-xl border border-slate-200 bg-slate-50 p-6 md:flex md:items-center md:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Not sure which plan fits?
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Create a free account. You can change the plan after you connect
            your first store.
          </p>
        </div>
        <div className="mt-4 md:mt-0">
          <Link href="/signup">
            <Button size="lg">Create free account</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
