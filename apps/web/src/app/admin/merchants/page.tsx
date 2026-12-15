'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import {
  formatDate,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface MerchantRow {
  id: string;
  name: string;
  slug: string | null;
  registrationStatus: string;
  businessEmail: string | null;
  country: string | null;
  createdAt: string;
  ownerEmail: string | null;
  ownerName: string | null;
  planCode: string | null;
  planName: string | null;
  subscriptionStatus: string | null;
  storeCount: number;
}

interface MerchantListResult {
  items: MerchantRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: string[];
    plans: Array<{ code: string; name: string }>;
  };
}

const PAGE_SIZE = 20;

export default function AdminMerchantsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [plan, setPlan] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<MerchantListResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (plan) params.set('plan', plan);
    apiFetch<MerchantListResult>(`/api/v1/admin/merchants?${params.toString()}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load merchants');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, search, status, plan]);

  const selectClass =
    'h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Merchants</h1>
        <p className="text-sm text-slate-500">
          Every business registered on the platform.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search name, slug, or email"
            className="w-full sm:w-72"
          />
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by registration status"
          >
            <option value="">All statuses</option>
            {(data?.filters.statuses ?? []).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          <select
            value={plan}
            onChange={(e) => {
              setPlan(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by plan"
          >
            <option value="">All plans</option>
            {(data?.filters.plans ?? []).map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
          {(search || status || plan) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setStatus('');
                setPlan('');
                setPage(1);
              }}
            >
              Clear filters
            </Button>
          )}
        </CardContent>
      </Card>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-5">
          {!data && loading ? (
            <p className="text-sm text-slate-500">Loading merchants...</p>
          ) : !data || data.items.length === 0 ? (
            <p className="text-sm text-slate-500">No merchants match your filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Merchant</th>
                    <th className="py-2 pr-3 font-medium">Owner</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Plan</th>
                    <th className="py-2 pr-3 font-medium">Stores</th>
                    <th className="py-2 font-medium">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((merchant) => (
                    <tr key={merchant.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/merchants/${merchant.id}`}
                          className="font-medium text-slate-900 underline-offset-2 hover:underline"
                        >
                          {merchant.name}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {merchant.slug ?? merchant.id}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div>{merchant.ownerName ?? '—'}</div>
                        <div className="text-xs text-slate-500">
                          {merchant.ownerEmail ?? merchant.businessEmail ?? '—'}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={statusVariant(merchant.registrationStatus)}>
                          {prettyLabel(merchant.registrationStatus)}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3">
                        {merchant.planName ? (
                          <span className="flex items-center gap-1.5">
                            {merchant.planName}
                            {merchant.subscriptionStatus && (
                              <Badge variant={statusVariant(merchant.subscriptionStatus)}>
                                {prettyLabel(merchant.subscriptionStatus)}
                              </Badge>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">none</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 tabular-nums">{merchant.storeCount}</td>
                      <td className="py-3 text-slate-500">
                        {formatDate(merchant.createdAt)}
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
                Showing {(data.page - 1) * data.pageSize + 1}–
                {Math.min(data.page * data.pageSize, data.total)} of {data.total}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(p - 1, 1))}
                >
                  Previous
                </Button>
                <span className="tabular-nums">
                  Page {data.page} of {data.totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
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
    </div>
  );
}
