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
  Input,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import {
  formatDate,
  formatMoney,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface SubscriptionRow {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  ownerEmail: string | null;
  planCode: string;
  planName: string;
  monthlyPriceCents: number;
  status: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string;
  cancelledAt: string | null;
  createdAt: string;
}

interface SubscriptionListResult {
  items: SubscriptionRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: string[];
    plans: Array<{ code: string; name: string }>;
  };
}

interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  limits: {
    maxStores: number;
    monthlyAiUnits: number;
    monthlyApiRequests: number;
    maxUsers: number;
    storageMb: number;
    features: string[];
  };
  isActive: boolean;
  subscriberCount: number;
}

const PAGE_SIZE = 20;

export default function AdminSubscriptionsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [plan, setPlan] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SubscriptionListResult | null>(null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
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
    apiFetch<SubscriptionListResult>(
      `/api/v1/admin/subscriptions?${params.toString()}`,
    )
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load subscriptions',
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, search, status, plan]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<PlanRow[]>('/api/v1/admin/subscriptions/plans')
      .then((result) => {
        if (!cancelled) setPlans(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load plans');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectClass =
    'h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Subscriptions</h1>
        <p className="text-sm text-slate-500">
          Merchant plans, prices, and limits.
        </p>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
          Plans
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((item) => (
            <Card key={item.code}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{item.name}</CardTitle>
                  <Badge variant={item.isActive ? 'success' : 'outline'}>
                    {item.isActive ? 'active' : 'inactive'}
                  </Badge>
                </div>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-baseline justify-between">
                  <span className="text-xl font-semibold">
                    {formatMoney(item.monthlyPriceCents)}
                    <span className="text-xs font-normal text-slate-500">
                      /month
                    </span>
                  </span>
                  <span className="text-xs text-slate-500">
                    {item.subscriberCount} subscriber
                    {item.subscriberCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                  <span>Stores: {item.limits.maxStores}</span>
                  <span>Team: {item.limits.maxUsers}</span>
                  <span>
                    AI units: {item.limits.monthlyAiUnits.toLocaleString()}
                  </span>
                  <span>
                    API: {item.limits.monthlyApiRequests.toLocaleString()}
                  </span>
                </div>
                <Link
                  href={`/admin/subscriptions/plans/${item.code}`}
                  className="inline-block text-xs font-medium text-slate-900 underline"
                >
                  Edit plan
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search merchant or owner email"
            className="w-full sm:w-72"
          />
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by subscription status"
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
        <CardHeader>
          <CardTitle>Merchant subscriptions</CardTitle>
          <CardDescription>
            To assign or change a plan, open the merchant.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!data && loading ? (
            <p className="text-sm text-slate-500">Loading subscriptions...</p>
          ) : !data || data.items.length === 0 ? (
            <p className="text-sm text-slate-500">
              No subscriptions match your filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Merchant</th>
                    <th className="py-2 pr-3 font-medium">Plan</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Trial ends</th>
                    <th className="py-2 pr-3 font-medium">Renews / ends</th>
                    <th className="py-2 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/merchants/${row.organizationId}`}
                          className="font-medium text-slate-900 underline-offset-2 hover:underline"
                        >
                          {row.organizationName}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {row.ownerEmail ?? row.organizationSlug ?? row.organizationId}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div>{row.planName}</div>
                        <div className="text-xs text-slate-500">
                          {formatMoney(row.monthlyPriceCents)}/month
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={statusVariant(row.status)}>
                          {prettyLabel(row.status)}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3 text-slate-500">
                        {formatDate(row.trialEndsAt)}
                      </td>
                      <td className="py-3 pr-3 text-slate-500">
                        {formatDate(row.currentPeriodEnd)}
                      </td>
                      <td className="py-3 text-slate-500">
                        {formatDate(row.createdAt)}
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
