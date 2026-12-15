import Link from 'next/link';
import {
  Bell,
  CheckSquare,
  Layers,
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
import { PricingPreview } from '@/components/pricing-preview';

const FEATURES = [
  {
    icon: Store,
    title: 'One view for every store',
    body: 'Connect WooCommerce, Shopify, Laravel, Next.js, or a custom store. Products, orders, and stock land in one workspace.',
  },
  {
    icon: Bell,
    title: 'Problems found for you',
    body: 'Low stock, slow-moving products, and order failures are detected and explained, not left in a report.',
  },
  {
    icon: CheckSquare,
    title: 'Actions with your approval',
    body: 'The assistant proposes a change. Nothing runs on your store until you approve it.',
  },
  {
    icon: TrendingUp,
    title: 'Growth insights',
    body: 'See which products earn, which stock ties up money, and where a small change can raise sales.',
  },
  {
    icon: Layers,
    title: 'Multi-store control',
    body: 'Add each store to one workspace. Each store keeps its own key, status, and error message.',
  },
  {
    icon: Plug,
    title: 'Built to connect',
    body: 'Scoped API keys, signed webhooks, and a simple ingest endpoint. Connect a store in minutes.',
  },
];

const STEPS = [
  {
    step: '1',
    title: 'Create your account',
    body: 'Sign up, then create a workspace for your business.',
  },
  {
    step: '2',
    title: 'Connect your store',
    body: 'Register the store and get a scoped API key and webhook secret.',
  },
  {
    step: '3',
    title: 'Work from one dashboard',
    body: 'Watch sales, stock, and integrations, then review proposed actions.',
  },
];

const PLATFORMS = ['WooCommerce', 'Shopify', 'Laravel', 'Next.js', 'Custom API'];

const FAQ = [
  {
    question: 'Does AIEM change my store by itself?',
    answer:
      'No. AIEM proposes an action and waits. A workspace member approves or rejects it in the Approvals page. Every result is logged.',
  },
  {
    question: 'Which platforms can I connect?',
    answer:
      'WooCommerce, Shopify, Laravel, Next.js, and custom stores through the API. You can add more than one store to a workspace.',
  },
  {
    question: 'Can I start for free?',
    answer:
      'Yes. The Free Sandbox plan costs $0 and includes one store, basic monitoring, and 100 AI units each month.',
  },
  {
    question: 'Is my store data safe?',
    answer:
      'Each store gets its own API key and webhook secret. Keys are scoped to one store, and you can rotate a secret at any time.',
  },
];

export default function LandingPage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-6 py-16 md:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <Badge variant="secondary">AI operations for e-commerce</Badge>
            <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight md:text-5xl">
              One AI assistant for your e-commerce operations
            </h1>
            <p className="mt-5 text-lg text-slate-600">
              Connect your stores. AIEM reads sales, stock, and order data,
              shows what needs attention, and helps you act on it. Nothing runs
              without your approval.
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
            <p className="mt-3 text-xs text-slate-500">
              Free plan available. Works with WooCommerce, Shopify, Laravel,
              Next.js, and custom stores.
            </p>
          </div>

          <div
            aria-hidden="true"
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                Workspace overview
              </span>
              <Badge variant="secondary">Live</Badge>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Sales today</div>
                <div className="mt-1 text-lg font-bold">$4,280</div>
                <div className="text-xs text-emerald-600">+12% vs yesterday</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Open alerts</div>
                <div className="mt-1 text-lg font-bold">3</div>
                <div className="text-xs text-amber-600">1 critical</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs text-slate-500">Approvals</div>
                <div className="mt-1 text-lg font-bold">2</div>
                <div className="text-xs text-slate-500">Waiting for you</div>
              </div>
            </div>
            <div className="mt-3 space-y-2">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <div className="text-xs font-semibold text-amber-800">
                  Low stock
                </div>
                <div className="mt-0.5 text-sm text-slate-700">
                  Trail Jacket has 4 days of cover left at current sales speed.
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs font-semibold text-slate-700">
                  Action proposed
                </div>
                <div className="mt-0.5 text-sm text-slate-600">
                  Restock 40 units of Wool Socks. Wait for your approval.
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-xs font-semibold text-slate-700">
                  Order failures
                </div>
                <div className="mt-0.5 text-sm text-slate-600">
                  2 failed payments on Shopify store. Check the gateway.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-6xl px-6 py-8">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Works with the platforms you already use
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {PLATFORMS.map((platform) => (
              <span
                key={platform}
                className="rounded-full border border-slate-200 bg-white px-4 py-1.5 text-sm font-medium text-slate-700"
              >
                {platform}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            Everything you need for daily store operations
          </h2>
          <p className="mt-2 text-slate-600">
            Less time reading reports. More time making the right decision.
          </p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card key={feature.title}>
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
      </section>

      <section className="border-y border-slate-200 bg-slate-50">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            How it works
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map((item) => (
              <Card key={item.step} className="bg-white">
                <CardContent className="pt-5">
                  <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">
                    {item.step}
                  </div>
                  <div className="font-semibold">{item.title}</div>
                  <p className="mt-1 text-sm text-slate-600">{item.body}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Read-only by default. Actions run only after you approve them.
          </div>
        </div>
      </section>

      <PricingPreview />

      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">
            Common questions
          </h2>
        </div>
        <div className="mt-8 grid gap-3 md:grid-cols-2">
          {FAQ.map((item) => (
            <details
              key={item.question}
              className="rounded-lg border border-slate-200 bg-white p-4"
            >
              <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                {item.question}
              </summary>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </section>

      <section className="border-t border-slate-200 bg-slate-950">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 py-12 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Ready to connect your store?
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Create an account, then register your first store in minutes.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/signup">
              <Button size="lg">Create free account</Button>
            </Link>
            <Link href="/login">
              <Button size="lg" variant="secondary">
                Sign in
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
