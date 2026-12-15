import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Card, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { DOCS } from '@/content/docs';

export const metadata: Metadata = {
  title: 'Documentation — AIEM',
  description:
    'Guides for AIEM: getting started, connecting stores, API keys, alerts, approvals, and plans.',
};

export default function DocsPage() {
  const categories = Array.from(new Set(DOCS.map((doc) => doc.category)));

  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <h1 className="text-4xl font-bold tracking-tight md:text-5xl">
        Documentation
      </h1>
      <p className="mt-4 text-lg text-slate-600">
        Short guides to set up AIEM, connect a store, and run daily
        operations.
      </p>

      <div className="mt-10 space-y-10">
        {categories.map((category) => (
          <section key={category}>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              {category}
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {DOCS.filter((doc) => doc.category === category).map((doc) => (
                <Link key={doc.slug} href={`/docs/${doc.slug}`}>
                  <Card className="h-full bg-white transition-colors hover:border-slate-400">
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between gap-2">
                        <span>{doc.title}</span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                      </CardTitle>
                      <CardDescription>{doc.description}</CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
