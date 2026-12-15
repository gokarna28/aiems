'use client';

import React, { useEffect, useState } from 'react';
import { Badge, Button, Card, CardContent, Input } from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import { formatDateTime, prettyLabel } from '@/lib/admin-format';

interface AuditLogRow {
  id: string;
  createdAt: string;
  actorType: string;
  actorRole: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  organizationId: string | null;
  organizationName: string | null;
  storeId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
}

interface AuditLogListResult {
  items: AuditLogRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    actorTypes: string[];
    categories: string[];
  };
}

const PAGE_SIZE = 20;

const selectClass =
  'h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

export default function AdminAuditLogsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [actorType, setActorType] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditLogListResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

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
    if (actorType) params.set('actorType', actorType);
    if (category) params.set('category', category);
    setLoading(true);
    apiFetch<AuditLogListResult>(`/api/v1/admin/audit-logs?${params.toString()}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load audit logs');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, search, actorType, category]);

  const hasFilters = Boolean(search || actorType || category);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Audit logs</h1>
        <p className="text-sm text-slate-500">
          Append-only history of platform admin, merchant, system, and AI
          actions.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search action, resource, actor, merchant, IP"
            className="w-full sm:w-80"
          />
          <select
            value={actorType}
            onChange={(e) => {
              setActorType(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by actor type"
          >
            <option value="">All actor types</option>
            {(data?.filters.actorTypes ?? []).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by action category"
          >
            <option value="">All action categories</option>
            {(data?.filters.categories ?? []).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setActorType('');
                setCategory('');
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
            <p className="text-sm text-slate-500">Loading audit logs...</p>
          ) : !data || data.items.length === 0 ? (
            <p className="text-sm text-slate-500">No audit log entries match your filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Time</th>
                    <th className="py-2 pr-3 font-medium">Actor</th>
                    <th className="py-2 pr-3 font-medium">Action</th>
                    <th className="py-2 pr-3 font-medium">Resource</th>
                    <th className="py-2 pr-3 font-medium">Merchant</th>
                    <th className="py-2 pr-3 font-medium">IP</th>
                    <th className="py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((entry) => (
                    <React.Fragment key={entry.id}>
                      <tr className="hover:bg-slate-50">
                        <td className="py-3 pr-3 whitespace-nowrap text-xs text-slate-500">
                          {formatDateTime(entry.createdAt)}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium">
                            {entry.actorName ?? entry.actorEmail ?? 'System'}
                          </div>
                          <div className="text-xs text-slate-500">
                            {entry.actorEmail ?? entry.actorUserId ?? '—'}
                          </div>
                          <div className="mt-1 flex items-center gap-1">
                            <Badge variant="secondary">
                              {prettyLabel(entry.actorType)}
                            </Badge>
                            {entry.actorRole && (
                              <span className="text-xs text-slate-500">
                                {entry.actorRole}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                            {entry.action}
                          </code>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="text-xs text-slate-600">
                            {entry.resourceType}
                          </div>
                          <div className="text-xs text-slate-400">
                            {entry.resourceId}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-xs text-slate-600">
                          {entry.organizationName ??
                            entry.organizationId ??
                            '—'}
                        </td>
                        <td className="py-3 pr-3 text-xs text-slate-500">
                          {entry.ipAddress ?? '—'}
                        </td>
                        <td className="py-3">
                          {entry.metadata &&
                          Object.keys(entry.metadata).length > 0 ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                setExpandedId(
                                  expandedId === entry.id ? null : entry.id,
                                )
                              }
                            >
                              {expandedId === entry.id ? 'Hide' : 'View'}
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                      {expandedId === entry.id && entry.metadata && (
                        <tr className="bg-slate-50">
                          <td colSpan={7} className="px-3 py-3">
                            <pre className="overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">
                              {JSON.stringify(entry.metadata, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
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
