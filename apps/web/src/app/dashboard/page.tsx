'use client';

import React, { useEffect, useState } from 'react';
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
import { DashboardShell } from '@/components/dashboard-shell';
import { RevenueChart } from '@/components/revenue-chart';
import { apiFetch } from '@/lib/api-client';

interface WorkspaceSummary {
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
  } | null;
  subscription: {
    status: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string;
    plan: {
      code: string;
      name: string;
      monthlyPriceCents: number;
      limits: {
        maxStores: number;
        monthlyAiUnits: number;
        monthlyApiRequests: number;
        maxUsers: number;
        storageMb: number;
        features: string[];
      };
    };
  } | null;
  stores: Array<{
    id: string;
    name: string;
    platform: string;
    domain: string;
    status: string;
    lastSyncedAt: string | null;
    lastErrorMessage: string | null;
  }>;
  integrationRequests: Array<{
    id: string;
    platform: string;
    title: string;
    status: string;
    createdAt: string;
  }>;
}

const STATUS_VARIANT: Record<
  string,
  'success' | 'warning' | 'destructive' | 'secondary' | 'outline'
> = {
  active: 'success',
  connected: 'success',
  approved: 'success',
  trial: 'warning',
  pending: 'warning',
  syncing: 'warning',
  under_review: 'warning',
  in_progress: 'warning',
  waiting_for_merchant: 'warning',
  suspended: 'destructive',
  rejected: 'destructive',
  error: 'destructive',
  expired: 'destructive',
  cancelled: 'destructive',
};

function statusVariant(status: string) {
  return STATUS_VARIANT[status] ?? 'outline';
}

function label(value: string) {
  return value.replace(/_/g, ' ');
}

function money(cents: number) {
  return `$${(cents / 100).toFixed(0)}/month`;
}

function DashboardContent({ orgId }: { orgId: string }) {
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<WorkspaceSummary>('/api/v1/workspace/summary', {
      organizationId: orgId,
    })
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load workspace',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  const openRequests =
    summary?.integrationRequests.filter(
      (request) => !['completed', 'rejected'].includes(request.status),
    ).length ?? 0;
  const subscription = summary?.subscription ?? null;
  const plan = subscription?.plan ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {summary?.organization?.name ?? 'Workspace'}
          </h1>
          <p className="text-sm text-slate-500">
            Operations overview of your connected stores.
          </p>
        </div>
        <Link href="/stores">
          <Button>Register store</Button>
        </Link>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Connected stores</CardDescription>
            <CardTitle className="text-2xl">
              {summary?.stores.length ?? '—'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Current plan</CardDescription>
            <CardTitle className="text-2xl">{plan?.name ?? 'None'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Integration requests</CardDescription>
            <CardTitle className="text-2xl">
              {summary ? openRequests : '—'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Account status</CardDescription>
            <CardTitle className="text-2xl">
              {summary?.organization ? (
                <Badge
                  variant={statusVariant(summary.organization.registrationStatus)}
                >
                  {label(summary.organization.registrationStatus)}
                </Badge>
              ) : (
                '—'
              )}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Your plan</CardTitle>
            <CardDescription>
              Assigned by the AIEM team. Contact support to change it.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!plan ? (
              <p className="text-slate-500">
                No plan assigned yet. Your workspace runs on the free limits until
                a plan is set.
              </p>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{plan.name}</span>
                  <Badge variant={statusVariant(subscription?.status ?? '')}>
                    {label(subscription?.status ?? 'none')}
                  </Badge>
                </div>
                <div className="text-slate-500">
                  {money(plan.monthlyPriceCents)} ·{' '}
                  {subscription?.status === 'trial' &&
                  subscription.trialEndsAt
                    ? `trial ends ${new Date(subscription.trialEndsAt).toLocaleDateString()}`
                    : `renews ${new Date(subscription!.currentPeriodEnd).toLocaleDateString()}`}
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                  <div>
                    <div className="text-xs text-slate-500">Stores</div>
                    <div className="font-medium">{plan.limits.maxStores}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Team members</div>
                    <div className="font-medium">{plan.limits.maxUsers}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">AI units / month</div>
                    <div className="font-medium">
                      {plan.limits.monthlyAiUnits.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">API requests / month</div>
                    <div className="font-medium">
                      {plan.limits.monthlyApiRequests.toLocaleString()}
                    </div>
                  </div>
                </div>
                {plan.limits.features.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                    {plan.limits.features.map((feature) => (
                      <Badge key={feature} variant="outline">
                        {label(feature)}
                      </Badge>
                    ))}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Integrations</CardTitle>
            <CardDescription>
              Connection state for each store and platform.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!summary ? (
              <p className="text-sm text-slate-500">Loading integrations...</p>
            ) : summary.stores.length === 0 ? (
              <p className="text-sm text-slate-500">
                No stores connected yet.{' '}
                <Link href="/stores" className="font-medium text-slate-900 underline">
                  Register your first store
                </Link>
                .
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {summary.stores.map((store) => (
                  <div key={store.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{store.name}</div>
                        <div className="truncate text-xs text-slate-500">
                          {store.platform} · {store.domain}
                        </div>
                      </div>
                      <Badge variant={statusVariant(store.status)}>
                        {label(store.status)}
                      </Badge>
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {store.lastSyncedAt
                        ? `last sync ${new Date(store.lastSyncedAt).toLocaleString()}`
                        : 'never synced'}
                    </div>
                    {store.lastErrorMessage && (
                      <div className="mt-1 text-xs text-red-600">
                        {store.lastErrorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {summary && summary.integrationRequests.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                  Integration requests
                </div>
                <div className="space-y-2">
                  {summary.integrationRequests.map((request) => (
                    <div
                      key={request.id}
                      className="flex items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="truncate">{request.title}</div>
                        <div className="text-xs text-slate-500">
                          {request.platform} ·{' '}
                          {new Date(request.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      <Badge variant={statusVariant(request.status)}>
                        {label(request.status)}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Revenue trend</CardTitle>
          <CardDescription>
            Populates once store ingestion is enabled.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RevenueChart />
        </CardContent>
      </Card>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => <DashboardContent orgId={activeOrg.id} />}
    </DashboardShell>
  );
}
