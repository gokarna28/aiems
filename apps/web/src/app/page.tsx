import Link from 'next/link';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';

const FEATURES = [
  {
    title: 'One view for every store',
    body: 'Connect WooCommerce, Shopify or a custom store. Products, orders, and stock land in one workspace.',
  },
  {
    title: 'Problems found for you',
    body: 'Low stock, slow-moving products, and order failures are detected and explained, not left in a report.',
  },
  {
    title: 'Actions with your approval',
    body: 'The assistant proposes a change. Nothing runs on your store until you approve it.',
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

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold tracking-tight">AIEM</span>
            <Badge variant="secondary">AI operations</Badge>
          </div>
          <nav className="flex items-center gap-2">
            <Link href="/login">
              <Button variant="ghost">Sign in</Button>
            </Link>
            <Link href="/signup">
              <Button>Create account</Button>
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 py-16 md:py-24">
          <div className="max-w-3xl">
            <h1 className="text-4xl font-bold leading-tight tracking-tight md:text-5xl">
              One AI assistant for your e-commerce operations
            </h1>
            <p className="mt-5 text-lg text-slate-600">
              Connect your stores. AIEM reads sales, stock, and order data, shows
              what needs attention, and helps you act on it.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup">
                <Button size="lg">Create free account</Button>
              </Link>
              <Link href="/login">
                <Button size="lg" variant="outline">
                  Sign in to dashboard
                </Button>
              </Link>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Works with WooCommerce, Shopify, Laravel, Next.js, and custom stores.
            </p>
          </div>
        </section>

        <section className="border-y border-slate-200 bg-slate-50">
          <div className="mx-auto grid max-w-6xl gap-4 px-6 py-14 md:grid-cols-3">
            {FEATURES.map((feature) => (
              <Card key={feature.title} className="bg-white">
                <CardHeader>
                  <CardTitle>{feature.title}</CardTitle>
                  <CardDescription>{feature.body}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-bold tracking-tight">How it works</h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {STEPS.map((item) => (
              <Card key={item.step}>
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
      </main>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-6 text-xs text-slate-500 md:flex-row md:items-center md:justify-between">
          <span>© 2026 AIEM. AI e-commerce operations assistant.</span>
          <span className="flex gap-4">
            <Link href="/login" className="hover:text-slate-900">
              Sign in
            </Link>
            <Link href="/signup" className="hover:text-slate-900">
              Create account
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
