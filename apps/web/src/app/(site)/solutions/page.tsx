import type { Metadata } from 'next';
import Link from 'next/link';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';

export const metadata: Metadata = {
  title: 'Solutions — AIEM',
  description:
    'AIEM for single-store merchants, multi-store brands, agencies, and operations teams.',
};

const SOLUTIONS = [
  {
    title: 'Single-store merchants',
    audience: 'You run one store and do most of the work yourself.',
    challenge:
      'Stock issues and failed orders hide in product lists and reports. You find them after a customer complains.',
    helps: [
      'Alerts that name the product and the reason.',
      'A daily digest with the few items that need action.',
      'Approvals so a suggestion never runs unseen.',
    ],
  },
  {
    title: 'Multi-store brands',
    audience: 'You run two or more stores on different platforms.',
    challenge:
      'Each store has its own admin. Comparing them takes hours, and the store that needs help is not always clear.',
    helps: [
      'All stores in one workspace with one alert list.',
      'Each store keeps its own key, status, and error message.',
      'Approvals that name the store where a change will run.',
    ],
  },
  {
    title: 'Agencies and developers',
    audience: 'You build or manage stores for clients.',
    challenge:
      'Every client stack is different. A separate monitoring tool for each platform does not scale.',
    helps: [
      'One API for WooCommerce, Shopify, Laravel, Next.js, and custom stores.',
      'Scoped keys and signed webhooks for each store.',
      'Workspace access per client, with a clear audit trail.',
    ],
  },
  {
    title: 'Operations teams',
    audience: 'Several people watch stock, orders, and sales each day.',
    challenge:
      'Decisions happen in chat and email. Nobody can say who changed what, or why.',
    helps: [
      'Approvals with the reason and expected result on one screen.',
      'An audit log with the user, action, and time.',
      'Role-based access for owners, admins, and staff.',
    ],
  },
];

export default function SolutionsPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-16">
      <div className="max-w-2xl">
        <h1 className="text-4xl font-bold tracking-tight md:text-5xl">
          Solutions for the way you run stores
        </h1>
        <p className="mt-4 text-lg text-slate-600">
          One product, set up for your team. Choose the path that looks like
          your business.
        </p>
      </div>

      <div className="mt-10 grid gap-5 md:grid-cols-2">
        {SOLUTIONS.map((solution) => (
          <Card key={solution.title} className="bg-white">
            <CardHeader>
              <CardTitle>{solution.title}</CardTitle>
              <CardDescription>{solution.audience}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  The challenge
                </div>
                <p className="mt-1 text-sm leading-6 text-slate-600">
                  {solution.challenge}
                </p>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  How AIEM helps
                </div>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-600">
                  {solution.helps.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-12 rounded-xl border border-slate-200 bg-slate-50 p-6 md:flex md:items-center md:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Find the plan for your setup
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Compare store limits, AI units, and features on the pricing page.
          </p>
        </div>
        <div className="mt-4 flex gap-2 md:mt-0">
          <Link href="/pricing">
            <Button>See pricing</Button>
          </Link>
          <Link href="/signup">
            <Button variant="outline">Create account</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
