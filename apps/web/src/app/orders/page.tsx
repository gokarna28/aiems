'use client';

import React, { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
} from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { ConnectStoreGate } from '@/components/connected-gate';
import { apiFetch } from '@/lib/api-client';
import { formatMoney } from '@/lib/workspace';
import {
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface OrderRow {
  id: string;
  orderNumber: string;
  storeName: string;
  status: string;
  financialStatus: string;
  totalCents: number;
  currency: string;
  placedAt: string;
  itemCount: number;
  units: number;
}

interface OrdersResponse {
  items: OrderRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const STATUS_OPTIONS = [
  'pending',
  'processing',
  'completed',
  'cancelled',
  'refunded',
  'failed',
];

function OrdersContent({
  orgId,
  connected,
  summaryLoaded,
}: {
  orgId: string;
  connected: boolean;
  summaryLoaded: boolean;
}) {
  const [data, setData] = useState<OrdersResponse | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page) });
    if (query) params.set('search', query);
    if (status) params.set('status', status);
    apiFetch<OrdersResponse>(`/api/v1/commerce/orders?${params.toString()}`, {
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
          setError(
            err instanceof Error ? err.message : 'Failed to load orders',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, connected, page, query, status]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput.trim());
  };

  if (!summaryLoaded) {
    return <p className="text-sm text-slate-500">Loading...</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
        <p className="text-sm text-slate-500">
          Orders from your connected stores.
        </p>
      </div>

      {!connected ? (
        <ConnectStoreGate pageName="orders" />
      ) : (
        <>
          {error && (
            <Card className="border-red-200 bg-red-50">
              <CardContent className="pt-5 text-sm text-red-700">
                {error}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <CardTitle>Order list</CardTitle>
              <div className="flex flex-wrap gap-2">
                <select
                  value={status}
                  onChange={(e) => {
                    setPage(1);
                    setStatus(e.target.value);
                  }}
                  className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="">All statuses</option>
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {prettyLabel(option)}
                    </option>
                  ))}
                </select>
                <form onSubmit={submitSearch} className="flex gap-2">
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search order number"
                    className="w-48"
                  />
                  <Button type="submit" variant="outline">
                    Search
                  </Button>
                </form>
              </div>
            </CardHeader>
            <CardContent>
              {!data ? (
                <p className="text-sm text-slate-500">Loading orders...</p>
              ) : data.items.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No orders found for this workspace.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                        <th className="py-2 pr-3 font-medium">Order</th>
                        <th className="py-2 pr-3 font-medium">Store</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">Payment</th>
                        <th className="py-2 pr-3 font-medium">Units</th>
                        <th className="py-2 pr-3 font-medium">Total</th>
                        <th className="py-2 font-medium">Placed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.items.map((order) => (
                        <tr key={order.id}>
                          <td className="py-2.5 pr-3 font-medium">
                            {order.orderNumber}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-500">
                            {order.storeName}
                          </td>
                          <td className="py-2.5 pr-3">
                            <Badge variant={statusVariant(order.status)}>
                              {prettyLabel(order.status)}
                            </Badge>
                          </td>
                          <td className="py-2.5 pr-3">
                            <Badge
                              variant={statusVariant(order.financialStatus)}
                            >
                              {prettyLabel(order.financialStatus)}
                            </Badge>
                          </td>
                          <td className="py-2.5 pr-3">{order.units}</td>
                          <td className="py-2.5 pr-3">
                            {formatMoney(order.totalCents, order.currency)}
                          </td>
                          <td className="py-2.5 text-slate-500">
                            {formatDateTime(order.placedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {data && data.total > 0 && (
                <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Showing page {data.page} of {data.totalPages} ·{' '}
                    {data.total} order(s)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page <= 1 || loading}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page >= data.totalPages || loading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export default function OrdersPage() {
  return (
    <DashboardShell>
      {({ activeOrg, connected, summaryLoaded }) => (
        <OrdersContent
          orgId={activeOrg.id}
          connected={connected}
          summaryLoaded={summaryLoaded}
        />
      )}
    </DashboardShell>
  );
}
