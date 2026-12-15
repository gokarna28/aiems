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
  type BadgeTone,
} from '@/lib/admin-format';

interface TicketRow {
  id: string;
  subject: string;
  priority: string;
  status: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  submittedByEmail: string | null;
  assignedAdminId: string | null;
  assignedAdminName: string | null;
  assignedAdminEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TicketListResult {
  items: TicketRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: string[];
    priorities: string[];
  };
}

const PAGE_SIZE = 20;

function priorityVariant(priority: string): BadgeTone {
  if (priority === 'urgent') return 'destructive';
  if (priority === 'high') return 'warning';
  if (priority === 'normal') return 'outline';
  return 'secondary';
}

export default function AdminSupportPage() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<TicketListResult | null>(null);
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
    if (priority) params.set('priority', priority);
    apiFetch<TicketListResult>(
      `/api/v1/admin/support-tickets?${params.toString()}`,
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
          err instanceof Error ? err.message : 'Failed to load support tickets',
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, search, status, priority]);

  const selectClass =
    'h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Support</h1>
        <p className="text-sm text-slate-500">
          Merchant support tickets and support notes.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search subject, merchant, store, or domain"
            className="w-full sm:w-80"
          />
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by ticket status"
          >
            <option value="">All statuses</option>
            {(data?.filters.statuses ?? []).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          <select
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by priority"
          >
            <option value="">All priorities</option>
            {(data?.filters.priorities ?? []).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          {(search || status || priority) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setStatus('');
                setPriority('');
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
            <p className="text-sm text-slate-500">Loading support tickets...</p>
          ) : !data || data.items.length === 0 ? (
            <p className="text-sm text-slate-500">
              No support tickets match your filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Ticket</th>
                    <th className="py-2 pr-3 font-medium">Merchant</th>
                    <th className="py-2 pr-3 font-medium">Store</th>
                    <th className="py-2 pr-3 font-medium">Priority</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Assignee</th>
                    <th className="py-2 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((ticket) => (
                    <tr key={ticket.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/support/${ticket.id}`}
                          className="font-medium text-slate-900 underline-offset-2 hover:underline"
                        >
                          {ticket.subject}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {ticket.submittedByEmail ?? 'unknown requester'}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <Link
                          href={`/admin/merchants/${ticket.organizationId}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {ticket.organizationName}
                        </Link>
                      </td>
                      <td className="py-3 pr-3">
                        {ticket.storeName ? (
                          <>
                            <div>{ticket.storeName}</div>
                            <div className="text-xs text-slate-500">
                              {ticket.storeDomain}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={priorityVariant(ticket.priority)}>
                          {prettyLabel(ticket.priority)}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={statusVariant(ticket.status)}>
                          {prettyLabel(ticket.status)}
                        </Badge>
                      </td>
                      <td className="py-3 pr-3">
                        {ticket.assignedAdminName ? (
                          <>
                            <div>{ticket.assignedAdminName}</div>
                            <div className="text-xs text-slate-500">
                              {ticket.assignedAdminEmail}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-amber-600">
                            unassigned
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-slate-500">
                        {formatDate(ticket.updatedAt)}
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
