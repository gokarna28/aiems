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

interface StoreRow {
  id: string;
  name: string;
  platform: string;
  domain: string;
  currency: string;
  status: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  organizationStatus: string;
  lastSyncedAt: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
  activeKeyPrefix: string | null;
  activeCredentialCount: number;
}

interface StoreListResult {
  items: StoreRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: string[];
    platforms: string[];
  };
}

const PAGE_SIZE = 20;

export default function AdminStoresPage() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [platform, setPlatform] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<StoreListResult | null>(null);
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
    if (platform) params.set('platform', platform);
    apiFetch<StoreListResult>(`/api/v1/admin/stores?${params.toString()}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load stores');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, search, status, platform]);

  const selectClass =
    'h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Stores</h1>
        <p className="text-sm text-slate-500">
          Every store registered on the platform.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search store, domain, or merchant"
            className="w-full sm:w-72"
          />
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by store status"
          >
            <option value="">All statuses</option>
            {(data?.filters.statuses ?? []).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          <select
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by platform"
          >
            <option value="">All platforms</option>
            {(data?.filters.platforms ?? []).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          {(search || status || platform) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setStatus('');
                setPlatform('');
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
            <p className="text-sm text-slate-500">Loading stores...</p>
          ) : !data || data.items.length === 0 ? (
            <p className="text-sm text-slate-500">No stores match your filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Store</th>
                    <th className="py-2 pr-3 font-medium">Merchant</th>
                    <th className="py-2 pr-3 font-medium">Platform</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Credentials</th>
                    <th className="py-2 pr-3 font-medium">Last sync</th>
                    <th className="py-2 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((store) => (
                    <tr key={store.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/stores/${store.id}`}
                          className="font-medium text-slate-900 underline-offset-2 hover:underline"
                        >
                          {store.name}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {store.domain}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/merchants/${store.organizationId}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {store.organizationName}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {store.organizationSlug ?? store.organizationId}
                        </div>
                      </td>
                      <td className="py-3 pr-3">{prettyLabel(store.platform)}</td>
                      <td className="py-3 pr-3">
                        <Badge variant={statusVariant(store.status)}>
                          {prettyLabel(store.status)}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3">
                        {store.activeKeyPrefix ? (
                          <code className="text-xs text-slate-600">
                            {store.activeKeyPrefix}…
                          </code>
                        ) : (
                          <span className="text-xs text-red-600">none active</span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-xs text-slate-500">
                        {store.lastSyncedAt
                          ? formatDate(store.lastSyncedAt)
                          : 'never'}
                      </td>
                      <td className="py-3 text-slate-500">
                        {formatDate(store.createdAt)}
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
