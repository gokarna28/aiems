'use client';

import React, { useEffect, useState } from 'react';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';

interface StatusCount {
  key: string;
  count: number;
}

interface Overview {
  generatedAt: string;
  merchants: {
    total: number;
    newLast7Days: number;
    newLast30Days: number;
    byStatus: StatusCount[];
  };
  stores: { total: number; byStatus: StatusCount[]; byPlatform: StatusCount[] };
  subscriptions: { total: number; byStatus: StatusCount[] };
  support: { open: number; byStatus: StatusCount[] };
  integrationRequests: { open: number; byStatus: StatusCount[] };
  recentMerchants: Array<{
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
    businessEmail: string | null;
    createdAt: string;
    ownerEmail: string | null;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    actorType: string;
    actorRole: string | null;
    createdAt: string;
    resourceType: string;
  }>;
  failingStores: Array<{
    id: string;
    name: string;
    domain: string;
    lastErrorMessage: string | null;
  }>;
  demoUsage: {
    hasDemoData: boolean;
    apiRequests: number;
    aiRequests: number;
    webhookEvents: number;
    workerJobs: number;
  };
}

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'destructive' | 'secondary' | 'outline'> = {
  active: 'success',
  connected: 'success',
  approved: 'success',
  pending: 'warning',
  trial: 'warning',
  under_review: 'warning',
  in_progress: 'warning',
  suspended: 'destructive',
  rejected: 'destructive',
  error: 'destructive',
  cancelled: 'destructive',
  expired: 'destructive',
  deactivated: 'destructive',
  open: 'warning',
  new: 'warning',
};

function statusVariant(status: string) {
  return STATUS_VARIANT[status] ?? 'outline';
}

function label(status: string) {
  return status.replace(/_/g, ' ');
}

function StatCard({
  title,
  value,
  hint,
  badge,
}: {
  title: string;
  value: string | number;
  hint?: string;
  badge?: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription className="flex items-center justify-between gap-2">
          <span>{title}</span>
          {badge}
        </CardDescription>
        <CardTitle className="text-2xl">{value}</CardTitle>
      </CardHeader>
      {hint && <CardContent className="pt-0 text-xs text-slate-500">{hint}</CardContent>}
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-slate-500">{children}</p>;
}

function Breakdown({
  rows,
  emptyText,
}: {
  rows: StatusCount[];
  emptyText: string;
}) {
  if (rows.length === 0) return <Empty>{emptyText}</Empty>;
  const max = Math.max(...rows.map((row) => row.count), 1);
  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div key={row.key}>
          <div className="mb-1 flex items-center justify-between text-sm">
            <span className="capitalize text-slate-600">{label(row.key)}</span>
            <span className="font-medium tabular-nums">{row.count}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-slate-800"
              style={{ width: `${Math.max((row.count / max) * 100, 3)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Overview>('/api/v1/admin/overview')
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load overview');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <Card className="border-red-200 bg-red-50">
        <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
      </Card>
    );
  }

  if (!data) {
    return <p className="text-sm text-slate-500">Loading platform metrics...</p>;
  }

  const activeSubs =
    data.subscriptions.byStatus.find((row) => row.key === 'active')?.count ?? 0;
  const trialSubs =
    data.subscriptions.byStatus.find((row) => row.key === 'trial')?.count ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Platform overview</h1>
          <p className="text-sm text-slate-500">
            Live counts from PostgreSQL. Updated{' '}
            {new Date(data.generatedAt).toLocaleString()}.
          </p>
        </div>
        {data.demoUsage.hasDemoData && (
          <Badge variant="warning">Demo usage data included</Badge>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Merchants"
          value={data.merchants.total}
          hint={`+${data.merchants.newLast7Days} in 7 days · +${data.merchants.newLast30Days} in 30 days`}
        />
        <StatCard
          title="Stores"
          value={data.stores.total}
          hint={`${data.stores.byStatus.find((s) => s.key === 'error')?.count ?? 0} with errors`}
        />
        <StatCard
          title="Subscriptions"
          value={data.subscriptions.total}
          hint={`${activeSubs} active · ${trialSubs} trial`}
        />
        <StatCard
          title="Open support tickets"
          value={data.support.open}
          hint={`${data.integrationRequests.open} integration request${data.integrationRequests.open === 1 ? '' : 's'} open`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Merchants by registration status</CardTitle>
            <CardDescription>Real organizations table</CardDescription>
          </CardHeader>
          <CardContent>
            <Breakdown
              rows={data.merchants.byStatus}
              emptyText="No merchants yet."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Stores by platform</CardTitle>
            <CardDescription>Real stores table</CardDescription>
          </CardHeader>
          <CardContent>
            <Breakdown rows={data.stores.byPlatform} emptyText="No stores yet." />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent registrations</CardTitle>
            <CardDescription>Newest 6 organizations</CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentMerchants.length === 0 ? (
              <Empty>No organizations yet.</Empty>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentMerchants.map((merchant) => (
                  <div
                    key={merchant.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{merchant.name}</div>
                      <div className="truncate text-xs text-slate-500">
                        {merchant.ownerEmail ?? merchant.businessEmail ?? 'no contact'} ·{' '}
                        {new Date(merchant.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <Badge variant={statusVariant(merchant.registrationStatus)}>
                      {label(merchant.registrationStatus)}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>Newest 8 audit log entries</CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentActivity.length === 0 ? (
              <Empty>No audit entries yet.</Empty>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentActivity.map((entry) => (
                  <div key={entry.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <code className="truncate text-xs text-slate-700">
                        {entry.action}
                      </code>
                      <span className="shrink-0 text-xs text-slate-400">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {entry.actorType}
                      {entry.actorRole ? ` · ${entry.actorRole}` : ''} ·{' '}
                      {entry.resourceType}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Integration health</CardTitle>
            <CardDescription>Stores reporting an error</CardDescription>
          </CardHeader>
          <CardContent>
            {data.failingStores.length === 0 ? (
              <Empty>No stores in an error state.</Empty>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.failingStores.map((store) => (
                  <div key={store.id} className="py-3">
                    <div className="font-medium">{store.name}</div>
                    <div className="text-xs text-slate-500">{store.domain}</div>
                    {store.lastErrorMessage && (
                      <div className="mt-1 text-xs text-red-600">
                        {store.lastErrorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Usage telemetry
              {data.demoUsage.hasDemoData && (
                <Badge variant="warning">Demo</Badge>
              )}
            </CardTitle>
            <CardDescription>
              Sum of usage_records. Live collectors arrive with real ingestion.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <div className="text-slate-500">API requests</div>
              <div className="text-lg font-semibold">
                {data.demoUsage.apiRequests.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-slate-500">AI requests</div>
              <div className="text-lg font-semibold">
                {data.demoUsage.aiRequests.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Webhook events</div>
              <div className="text-lg font-semibold">
                {data.demoUsage.webhookEvents.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Worker jobs</div>
              <div className="text-lg font-semibold">
                {data.demoUsage.workerJobs.toLocaleString()}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
