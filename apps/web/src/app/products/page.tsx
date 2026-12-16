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
import { prettyLabel, statusVariant } from '@/lib/admin-format';

interface ProductRow {
  id: string;
  title: string;
  sku: string | null;
  status: string;
  priceCents: number;
  currency: string;
  stock: number | null;
  storeName: string;
}

interface ProductsResponse {
  items: ProductRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function StockCell({ stock }: { stock: number | null }) {
  if (stock === null) return <span className="text-slate-400">—</span>;
  if (stock <= 0) return <Badge variant="destructive">Out of stock</Badge>;
  if (stock <= 5) return <Badge variant="warning">Low: {stock}</Badge>;
  return <span>{stock}</span>;
}

function ProductsContent({
  orgId,
  connected,
  summaryLoaded,
}: {
  orgId: string;
  connected: boolean;
  summaryLoaded: boolean;
}) {
  const [data, setData] = useState<ProductsResponse | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page) });
    if (query) params.set('search', query);
    apiFetch<ProductsResponse>(
      `/api/v1/commerce/products?${params.toString()}`,
      { organizationId: orgId },
    )
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load products',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, connected, page, query]);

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
        <h1 className="text-2xl font-bold tracking-tight">
          Products & Inventory
        </h1>
        <p className="text-sm text-slate-500">
          Products and stock from your connected stores.
        </p>
      </div>

      {!connected ? (
        <ConnectStoreGate pageName="products" />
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
              <CardTitle>Catalog</CardTitle>
              <form onSubmit={submitSearch} className="flex gap-2">
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search title or SKU"
                  className="w-56"
                />
                <Button type="submit" variant="outline">
                  Search
                </Button>
              </form>
            </CardHeader>
            <CardContent>
              {!data ? (
                <p className="text-sm text-slate-500">Loading products...</p>
              ) : data.items.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No products found for this workspace.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                        <th className="py-2 pr-3 font-medium">Product</th>
                        <th className="py-2 pr-3 font-medium">SKU</th>
                        <th className="py-2 pr-3 font-medium">Store</th>
                        <th className="py-2 pr-3 font-medium">Price</th>
                        <th className="py-2 pr-3 font-medium">Stock</th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.items.map((product) => (
                        <tr key={product.id}>
                          <td className="py-2.5 pr-3 font-medium">
                            {product.title}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-500">
                            {product.sku ?? '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-500">
                            {product.storeName}
                          </td>
                          <td className="py-2.5 pr-3">
                            {formatMoney(product.priceCents, product.currency)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <StockCell stock={product.stock} />
                          </td>
                          <td className="py-2.5">
                            <Badge variant={statusVariant(product.status)}>
                              {prettyLabel(product.status)}
                            </Badge>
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
                    {data.total} product(s)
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

export default function ProductsPage() {
  return (
    <DashboardShell>
      {({ activeOrg, connected, summaryLoaded }) => (
        <ProductsContent
          orgId={activeOrg.id}
          connected={connected}
          summaryLoaded={summaryLoaded}
        />
      )}
    </DashboardShell>
  );
}
