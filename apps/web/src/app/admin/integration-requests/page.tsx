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

interface RequestRow {
  id: string;
  title: string;
  platform: string;
  status: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  requestedByEmail: string | null;
  assignedAdminId: string | null;
  assignedAdminName: string | null;
  assignedAdminEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

interface RequestListResult {
  items: RequestRow[];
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

export default function AdminIntegrationRequestsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [platform, setPlatform] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RequestListResult | null>(null);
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
    apiFetch<RequestListResult>(
      `/api/v1/admin/integration-requests?${params.toString()}`,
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
          err instanceof Error
            ? err.message
            : 'Failed to load integration requests',
        );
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
        <h1 className="text-2xl font-bold tracking-tight">
          Integration requests
        </h1>
        <p className="text-sm text-slate-500">
          Merchant requests for new platform connections and setup help.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search title, merchant, store, or domain"
            className="w-full sm:w-80"
          />
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by request status"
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
            <p className="text-sm text-slate-500">
              Loading integration requests...
            </p>
          ) : !data || data.items.length === 0 ? (
            <p className="text-sm text-slate-500">
              No integration requests match your filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[940px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Request</th>
                    <th className="py-2 pr-3 font-medium">Merchant</th>
                    <th className="py-2 pr-3 font-medium">Store</th>
                    <th className="py-2 pr-3 font-medium">Platform</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Assignee</th>
                    <th className="py-2 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/integration-requests/${item.id}`}
                          className="font-medium text-slate-900 underline-offset-2 hover:underline"
                        >
                          {item.title}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {item.requestedByEmail ?? 'unknown requester'}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/merchants/${item.organizationId}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {item.organizationName}
                        </Link>
                      </td>
                      <td className="py-3 pr-3">
                        {item.storeName ? (
                          <>
                            <div>{item.storeName}</div>
                            <div className="text-xs text-slate-500">
                              {item.storeDomain}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        {prettyLabel(item.platform)}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={statusVariant(item.status)}>
                          {prettyLabel(item.status)}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3">
                        {item.assignedAdminName ? (
                          <>
                            <div>{item.assignedAdminName}</div>
                            <div className="text-xs text-slate-500">
                              {item.assignedAdminEmail}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-amber-600">
                            unassigned
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-slate-500">
                        {formatDate(item.updatedAt)}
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
