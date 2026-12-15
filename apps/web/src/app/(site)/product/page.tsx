import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Bell,
  CheckSquare,
  Layers,
  Mail,
  Plug,
  ShieldCheck,
  Store,
  TrendingUp,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';

export const metadata: Metadata = {
  title: 'Product — AIEM',
  description:
    'See what AIEM does: one dashboard for every store, problems found for you, growth insights, and actions with approval.',
};

const FEATURES = [
  {
    icon: Store,
    title: 'Unified dashboard',
    body: 'Sales, orders, stock, and store status in one place. Switch workspace or store without opening another tool.',
  },
  {
    icon: Bell,
    title: 'Alerts that explain the problem',
    body: 'Each alert names the product, the store, and the data behind it. Levels separate info from critical issues.',
  },
  {
    icon: Mail,
    title: 'Daily digest',
    body: 'A short daily email with sales, stock, and open alerts. Read it with your morning coffee.',
  },
  {
    icon: CheckSquare,
    title: 'Approvals before action',
    body: 'AIEM drafts a change and shows the reason and expected result. Nothing runs on your store until a person approves it.',
  },
  {
    icon: TrendingUp,
    title: 'AI growth insights',
    body: 'See which products earn, which stock ties up money, and where a small change can raise sales.',
  },
  {
    icon: Layers,
    title: 'Multi-store analytics',
    body: 'Compare stores in one workspace. Each store keeps its own API key, status, and last error message.',
  },
  {
    icon: Plug,
    title: 'Platform integrations',
    body: 'Connect WooCommerce, Shopify, Laravel, Next.js, or a custom store with a simple ingest API.',
  },
  {
    icon: ShieldCheck,
    title: 'Audit trail',
    body: 'Every approval, rejection, and run result is logged with the user and time, so you always know what changed.',
  },
];

const SAFETY = [
  {
    title: 'Read-only by default',
    body: 'AIEM reads product, order, and stock data first. Write access is off unless the platform allows it and you turn it on.',
  },
  {
    title: 'Scoped keys per store',
    body: 'Each store has its own API key. A key works for one store only, so a leak never reaches the others.',
  },
  {
    title: 'Signed webhooks',
    body: 'Each webhook event is signed with the store secret. Verify the signature before you trust the event.',
  },
  {
    title: 'You stay in control',
    body: 'Every proposed action waits for a person. Reject what you do not need, and see the full result after each run.',
  },
];

export default function ProductPage() {
  return (
    <div>
      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-3xl">
          <Badge variant="secondary">Product</Badge>
          <h1 className="mt-4 text-4xl font-bold tracking-tight md:text-5xl">
            Daily store operations, handled with you
          </h1>
          <p className="mt-4 text-lg text-slate-600">
            AIEM watches your stores, finds problems early, and prepares the
            next step. You approve it. The store stays under your control.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup">
              <Button size="lg">Create free account</Button>
            </Link>
            <Link href="/pricing">
              <Button size="lg" variant="outline">
                See pricing
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            What AIEM does
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card key={feature.title} className="bg-white">
                  <CardHeader>
                    <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900">
                      <Icon className="h-4 w-4 text-white" />
                    </div>
                    <CardTitle>{feature.title}</CardTitle>
                    <CardDescription>{feature.body}</CardDescription>
                  </CardHeader>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            Built for control
          </h2>
          <p className="mt-2 text-slate-600">
            AI can be useful only when you trust it. These rules make AIEM
            safe to run next to a live store.
          </p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {SAFETY.map((item) => (
            <div
              key={item.title}
              className="rounded-lg border border-slate-200 p-5"
            >
              <h3 className="font-semibold text-slate-900">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-t border-slate-200 bg-slate-950">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 py-12 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              See it with your own store
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Create an account and connect a store in a few minutes.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/signup">
              <Button size="lg">Create free account</Button>
            </Link>
            <Link href="/docs">
              <Button size="lg" variant="secondary">
                Read the docs
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
