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
import {
  formatMoney,
  formatNumber,
  type WorkspaceSubscription,
  type WorkspaceSummary,
} from '@/lib/workspace';
import {
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface CommerceOverview {
  connected: boolean;
  currency: string | null;
  kpis: {
    revenueCents: number;
    orderCount: number;
    averageOrderValueCents: number;
    unitsSold: number;
    lowStockCount: number;
    openAlertsCount: number;
    pendingApprovalsCount: number;
  } | null;
  revenueSeries: Array<{
    date: string;
    revenueCents: number;
    orderCount: number;
  }>;
  topProducts: Array<{
    title: string;
    sku: string | null;
    quantitySold: number;
    revenueCents: number;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    storeName: string;
    status: string;
    financialStatus: string;
    totalCents: number;
    currency: string;
    placedAt: string;
  }>;
}

function formatDay(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function KpiCard({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-2xl">{value}</CardTitle>
      </CardHeader>
    </Card>
  );
}

function PlanCard({
  subscription,
}: {
  subscription: WorkspaceSubscription | null;
}) {
  const plan = subscription?.plan ?? null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Subscription plan</CardTitle>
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
                {prettyLabel(subscription?.status ?? 'none')}
              </Badge>
            </div>
            <div className="text-slate-500">
              {formatMoney(plan.monthlyPriceCents)} / month ·{' '}
              {subscription?.status === 'trial' &&
              subscription.trialEndsAt
                ? `trial ends ${new Date(subscription.trialEndsAt).toLocaleDateString()}`
                : subscription
                  ? `renews ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}`
                  : ''}
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 md:grid-cols-4">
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
                  {formatNumber(plan.limits.monthlyAiUnits)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">
                  API requests / month
                </div>
                <div className="font-medium">
                  {formatNumber(plan.limits.monthlyApiRequests)}
                </div>
              </div>
            </div>
            {plan.limits.features.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                {plan.limits.features.map((feature) => (
                  <Badge key={feature} variant="outline">
                    {prettyLabel(feature)}
                  </Badge>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function DashboardContent({
  orgId,
  summary,
  summaryLoaded,
  connected,
}: {
  orgId: string;
  summary: WorkspaceSummary | null;
  summaryLoaded: boolean;
  connected: boolean;
}) {
  const [overview, setOverview] = useState<CommerceOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    apiFetch<CommerceOverview>('/api/v1/commerce/overview', {
      organizationId: orgId,
    })
      .then((data) => {
        if (!cancelled) {
          setOverview(data);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load analytics',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, connected]);

  const stores = summary?.stores ?? [];
  const currency = overview?.currency ?? 'USD';
  const pendingStore = stores.find((store) => store.status === 'pending');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {summary?.organization?.name ?? 'Workspace'}
          </h1>
          <p className="text-sm text-slate-500">
            Store connection, sales analytics, and your plan.
          </p>
        </div>
        <Link href="/stores">
          <Button>Manage stores</Button>
        </Link>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">
            {error}
          </CardContent>
        </Card>
      )}

      {!summaryLoaded ? (
        <Card>
          <CardContent className="pt-5 text-sm text-slate-500">
            Loading workspace...
          </CardContent>
        </Card>
      ) : (
        <>
          {!connected && (
            <Card>
              <CardHeader>
                <CardTitle>Getting started</CardTitle>
                <CardDescription>
                  Finish these steps to start using AIEM.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="space-y-2 text-sm text-slate-600">
                  <li className="flex items-center gap-2">
                    1. Account and workspace created{' '}
                    <Badge variant="success">Done</Badge>
                  </li>
                  <li className="flex flex-wrap items-center gap-2">
                    2. Add your WooCommerce store
                    {stores.length > 0 ? (
                      <Badge variant="success">Done</Badge>
                    ) : (
                      <Link href="/stores/new">
                        <Button size="sm" variant="outline">
                          Add store
                        </Button>
                      </Link>
                    )}
                  </li>
                  <li className="flex flex-wrap items-center gap-2">
                    3. Install the plugin and enter the pairing code
                    {pendingStore ? (
                      <Link href={`/stores/${pendingStore.id}/connect`}>
                        <Button size="sm" variant="outline">
                          Open connection
                        </Button>
                      </Link>
                    ) : (
                      <span className="text-xs text-slate-400">
                        Add a store first.
                      </span>
                    )}
                  </li>
                  <li>4. View sales analytics after the store connects.</li>
                </ol>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3">
              <div>
                <CardTitle>Store connection</CardTitle>
                <CardDescription>
                  Ecommerce data appears only when at least one store is
                  connected.
                </CardDescription>
              </div>
              <Badge variant={connected ? 'success' : 'warning'}>
                {connected ? 'Connected' : 'Not connected'}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {stores.length === 0 ? (
                <>
                  <p className="text-sm text-slate-600">
                    No stores yet. Register a store to start.
                  </p>
                  <Link href="/stores/new">
                    <Button>Add store</Button>
                  </Link>
                </>
              ) : (
                <div className="divide-y divide-slate-100">
                  {stores.map((store) => (
                    <div key={store.id} className="py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {store.name}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {prettyLabel(store.platform)} · {store.domain}
                          </div>
                        </div>
                        <Badge variant={statusVariant(store.status)}>
                          {prettyLabel(store.status)}
                        </Badge>
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        {store.lastSyncedAt
                          ? `last sync ${formatDateTime(store.lastSyncedAt)}`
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

              {stores.length > 0 && !connected && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <div className="font-semibold">
                    Store added, connection pending.
                  </div>
                  <p className="mt-1">
                    Open the store connection page and enter the pairing code in
                    the AIEMS WooCommerce plugin. The store shows as connected
                    after the plugin pairs.
                  </p>
                  {pendingStore && (
                    <Link href={`/stores/${pendingStore.id}/connect`}>
                      <Button className="mt-3" size="sm">
                        Open connection
                      </Button>
                    </Link>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {connected && overview ? (
            <>
              {overview.kpis && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <KpiCard
                      title="Revenue (30 days)"
                      value={formatMoney(overview.kpis.revenueCents, currency)}
                    />
                    <KpiCard
                      title="Orders (30 days)"
                      value={formatNumber(overview.kpis.orderCount)}
                    />
                    <KpiCard
                      title="Average order value"
                      value={formatMoney(
                        overview.kpis.averageOrderValueCents,
                        currency,
                      )}
                    />
                    <KpiCard
                      title="Units sold (30 days)"
                      value={formatNumber(overview.kpis.unitsSold)}
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <KpiCard
                      title="Low stock products"
                      value={formatNumber(overview.kpis.lowStockCount)}
                    />
                    <KpiCard
                      title="Open alerts"
                      value={formatNumber(overview.kpis.openAlertsCount)}
                    />
                    <KpiCard
                      title="Pending approvals"
                      value={formatNumber(overview.kpis.pendingApprovalsCount)}
                    />
                  </div>
                </>
              )}

              <Card>
                <CardHeader>
                  <CardTitle>Revenue trend</CardTitle>
                  <CardDescription>
                    Last 14 days from your connected stores.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <RevenueChart
                    data={overview.revenueSeries.map((point) => ({
                      day: formatDay(point.date),
                      revenue: point.revenueCents / 100,
                    }))}
                  />
                </CardContent>
              </Card>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>Top products</CardTitle>
                    <CardDescription>
                      Last 30 days by units sold.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {overview.topProducts.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No product sales yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {overview.topProducts.map((product) => (
                          <div
                            key={`${product.title}-${product.sku ?? ''}`}
                            className="flex items-center justify-between gap-3 py-2.5 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium">
                                {product.title}
                              </div>
                              <div className="text-xs text-slate-500">
                                {product.sku ?? 'No SKU'} ·{' '}
                                {formatNumber(product.quantitySold)} sold
                              </div>
                            </div>
                            <div className="font-medium">
                              {formatMoney(product.revenueCents, currency)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-3">
                    <div>
                      <CardTitle>Recent orders</CardTitle>
                      <CardDescription>
                        Latest orders from your connected stores.
                      </CardDescription>
                    </div>
                    <Link
                      href="/orders"
                      className="text-xs font-medium text-slate-600 underline"
                    >
                      View all
                    </Link>
                  </CardHeader>
                  <CardContent>
                    {overview.recentOrders.length === 0 ? (
                      <p className="text-sm text-slate-500">No orders yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {overview.recentOrders.map((order) => (
                          <div
                            key={order.id}
                            className="flex items-center justify-between gap-3 py-2.5 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium">
                                {order.orderNumber}
                              </div>
                              <div className="truncate text-xs text-slate-500">
                                {order.storeName} ·{' '}
                                {formatDateTime(order.placedAt)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-medium">
                                {formatMoney(order.totalCents, order.currency)}
                              </div>
                              <Badge variant={statusVariant(order.status)}>
                                {prettyLabel(order.status)}
                              </Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          ) : connected && !overview ? (
            <Card>
              <CardContent className="pt-5 text-sm text-slate-500">
                Loading analytics...
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Sales analytics</CardTitle>
                <CardDescription>
                  Connect a store to unlock sales, products, orders, alerts,
                  and approvals.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Link href="/stores">
                  <Button variant="outline">Go to stores</Button>
                </Link>
              </CardContent>
            </Card>
          )}

          <PlanCard subscription={summary?.subscription ?? null} />
        </>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <DashboardShell>
      {({ activeOrg, summary, summaryLoaded, connected }) => (
        <DashboardContent
          orgId={activeOrg.id}
          summary={summary}
          summaryLoaded={summaryLoaded}
          connected={connected}
        />
      )}
    </DashboardShell>
  );
}
