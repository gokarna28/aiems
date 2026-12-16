'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { apiFetch } from '@/lib/api-client';
import { formatMoney, formatNumber } from '@/lib/workspace';
import {
  formatDate,
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface UsageMetric {
  key: string;
  label: string;
  used: number;
  limit: number | null;
  unit: string;
  percent: number | null;
}

interface UsageResponse {
  period: { start: string; end: string };
  plan: { code: string; name: string; monthlyPriceCents: number };
  subscriptionStatus: string;
  metrics: UsageMetric[];
  spending: {
    currency: string;
    interval: string;
    planAmountCents: number;
    estimatedTotalCents: number;
    nextBillingDate: string;
    paymentEnabled: boolean;
  };
}

interface InvoiceItem {
  id: string;
  number: string | null;
  status: string;
  totalCents: number;
  currency: string;
  createdAt: string;
  url: string | null;
}

interface InvoicesResponse {
  items: InvoiceItem[];
  paymentEnabled: boolean;
}

function MetricRow({ metric }: { metric: UsageMetric }) {
  const percent = metric.percent ?? 0;
  const width = Math.min(100, Math.max(0, percent));
  const barColor =
    percent >= 100
      ? 'bg-red-500'
      : percent >= 80
        ? 'bg-amber-500'
        : 'bg-slate-900';
  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium">{metric.label}</span>
        <span className="text-slate-500">
          {formatNumber(metric.used)} {metric.unit}
          {metric.limit !== null && (
            <>
              {' '}
              / {formatNumber(metric.limit)} {metric.unit}
            </>
          )}
          {metric.percent !== null && (
            <span className="ml-2 text-xs text-slate-400">
              {metric.percent}%
            </span>
          )}
        </span>
      </div>
      {metric.limit !== null && (
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${barColor}`}
            style={{ width: `${width}%` }}
          />
        </div>
      )}
    </div>
  );
}

function BillingContent({ orgId }: { orgId: string }) {
  const [data, setData] = useState<UsageResponse | null>(null);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch<UsageResponse>('/api/v1/billing/usage', {
      organizationId: orgId,
    })
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load billing');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    apiFetch<InvoicesResponse>('/api/v1/billing/invoices', {
      organizationId: orgId,
    })
      .then((res) => {
        if (!cancelled) setInvoices(res.items);
      })
      .catch(() => {
        // Invoices are optional. Keep the usage view when this call fails.
      });

    return () => {
      cancelled = true;
    };
  }, [orgId]);

  if (loading && !data) {
    return <p className="text-sm text-slate-500">Loading billing...</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Billing</h1>
        <p className="text-sm text-slate-500">
          See your usage and plan cost for the current period.
        </p>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}

      {data && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardDescription>Current plan</CardDescription>
                <CardTitle className="flex items-center gap-2">
                  {data.plan.name}
                  <Badge variant={statusVariant(data.subscriptionStatus)}>
                    {prettyLabel(data.subscriptionStatus)}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-slate-600">
                <Link href="/subscription" className="font-medium underline">
                  View plans
                </Link>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>Plan price</CardDescription>
                <CardTitle>
                  {formatMoney(data.spending.planAmountCents)}
                  <span className="text-xs font-normal text-slate-500">
                    {' '}
                    / month
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                {formatDateTime(data.period.start)} to{' '}
                {formatDateTime(data.period.end)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription>Next billing date</CardDescription>
                <CardTitle className="text-lg">
                  {formatDateTime(data.spending.nextBillingDate)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                Estimated total: {formatMoney(data.spending.estimatedTotalCents)}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Usage this period</CardTitle>
              <CardDescription>
                Usage is counted from the start of your current billing period.
              </CardDescription>
            </CardHeader>
            <CardContent className="divide-y divide-slate-100">
              {data.metrics.map((metric) => (
                <MetricRow key={metric.key} metric={metric} />
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Spending</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <div className="flex items-center justify-between">
                <span>{data.plan.name} plan</span>
                <span className="font-medium text-slate-900">
                  {formatMoney(data.spending.planAmountCents)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                <span className="font-medium">Estimated total</span>
                <span className="font-semibold text-slate-900">
                  {formatMoney(data.spending.estimatedTotalCents)}
                </span>
              </div>
              <p className="pt-2 text-xs text-slate-500">
                {data.spending.paymentEnabled
                  ? 'Paid plans are billed through Stripe every 30 days. Invoices appear below after each charge.'
                  : 'Online payment is not set up yet. No charge is made.'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Invoices</CardTitle>
              <CardDescription>
                Invoices come from Stripe after each charge.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {invoices.length === 0 ? (
                <p className="text-sm text-slate-500">No invoices yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-sm">
                  {invoices.map((invoice) => (
                    <div
                      key={invoice.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <div>
                        <div className="font-medium">
                          {invoice.number ?? invoice.id}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatDate(invoice.createdAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant={statusVariant(invoice.status)}>
                          {prettyLabel(invoice.status)}
                        </Badge>
                        <span className="font-medium">
                          {formatMoney(invoice.totalCents)}
                        </span>
                        {invoice.url && (
                          <a
                            href={invoice.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-slate-900 underline"
                          >
                            View
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export default function BillingPage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => <BillingContent orgId={activeOrg.id} />}
    </DashboardShell>
  );
}
