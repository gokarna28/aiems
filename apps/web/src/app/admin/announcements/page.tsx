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
  announcementCategoryVariant,
  formatDate,
  prettyLabel,
} from '@/lib/admin-format';

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  category: string;
  targetScope: string;
  targetOrganizationIds: string[];
  targetOrganizations: Array<{ id: string; name: string; slug: string | null }>;
  publishedAt: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

interface AnnouncementListResult {
  items: AnnouncementRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    categories: string[];
    statuses: string[];
    merchants: Array<{ id: string; name: string }>;
  };
}

interface AdminMe {
  permissions: string[];
}

const PAGE_SIZE = 20;
const INITIAL_CATEGORIES = ['maintenance', 'feature', 'general'];

export default function AdminAnnouncementsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<AnnouncementListResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [permissions, setPermissions] = useState<string[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formBody, setFormBody] = useState('');
  const [formCategory, setFormCategory] = useState('general');
  const [formTargetScope, setFormTargetScope] = useState('all');
  const [selectedOrgIds, setSelectedOrgIds] = useState<string[]>([]);
  const [formPublishNow, setFormPublishNow] = useState(true);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<AdminMe>('/api/v1/admin/me')
      .then((me) => {
        if (!cancelled) setPermissions(me.permissions);
      })
      .catch(() => {
        // Actions stay hidden when permissions cannot be loaded.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if (status) params.set('status', status);
    apiFetch<AnnouncementListResult>(
      `/api/v1/admin/announcements?${params.toString()}`,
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
          err instanceof Error ? err.message : 'Failed to load announcements',
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, search, category, status, reloadKey]);

  const canManage = permissions.includes('announcements:manage');

  const resetForm = () => {
    setFormTitle('');
    setFormBody('');
    setFormCategory('general');
    setFormTargetScope('all');
    setSelectedOrgIds([]);
    setFormPublishNow(true);
    setFormError(null);
  };

  const createAnnouncement = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setMessage(null);
    if (formTitle.trim().length < 3) {
      setFormError('Title must have at least 3 characters.');
      return;
    }
    if (formBody.trim().length < 5) {
      setFormError('Body must have at least 5 characters.');
      return;
    }
    if (formTargetScope === 'selected' && selectedOrgIds.length === 0) {
      setFormError('Select at least one merchant.');
      return;
    }
    setCreating(true);
    try {
      await apiFetch('/api/v1/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: formTitle.trim(),
          body: formBody.trim(),
          category: formCategory,
          targetScope: formTargetScope,
          targetOrganizationIds:
            formTargetScope === 'selected' ? selectedOrgIds : [],
          publishNow: formPublishNow,
        }),
      });
      resetForm();
      setShowForm(false);
      setMessage(
        formPublishNow
          ? 'Announcement created and published.'
          : 'Announcement saved as a draft.',
      );
      setPage(1);
      setReloadKey((key) => key + 1);
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to create announcement',
      );
    } finally {
      setCreating(false);
    }
  };

  const selectClass =
    'h-9 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Announcements</h1>
          <p className="text-sm text-slate-500">
            Platform news, maintenance notices, and feature updates for
            merchants.
          </p>
        </div>
        {canManage && (
          <Button
            size="sm"
            onClick={() => {
              setShowForm((value) => !value);
              setFormError(null);
              setMessage(null);
            }}
          >
            {showForm ? 'Close form' : 'New announcement'}
          </Button>
        )}
      </div>

      {message && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="pt-5 text-sm text-emerald-800">
            {message}
          </CardContent>
        </Card>
      )}

      {showForm && canManage && (
        <Card>
          <CardHeader>
            <CardTitle>New announcement</CardTitle>
            <CardDescription>
              Send to all merchants or selected merchants. Changes are written
              to the audit log.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={createAnnouncement} className="space-y-4">
              <div>
                <label
                  htmlFor="announcement-title"
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Title
                </label>
                <Input
                  id="announcement-title"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Example: Scheduled maintenance on Sunday"
                  maxLength={160}
                />
              </div>
              <div>
                <label
                  htmlFor="announcement-body"
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Body
                </label>
                <textarea
                  id="announcement-body"
                  value={formBody}
                  onChange={(e) => setFormBody(e.target.value)}
                  rows={4}
                  placeholder="Write the announcement message."
                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="announcement-category"
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Category
                  </label>
                  <select
                    id="announcement-category"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className={`${selectClass} w-full`}
                  >
                    {(data?.filters.categories ?? INITIAL_CATEGORIES).map(
                      (value) => (
                        <option key={value} value={value}>
                          {prettyLabel(value)}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="announcement-scope"
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Audience
                  </label>
                  <select
                    id="announcement-scope"
                    value={formTargetScope}
                    onChange={(e) => setFormTargetScope(e.target.value)}
                    className={`${selectClass} w-full`}
                  >
                    <option value="all">All merchants</option>
                    <option value="selected">Selected merchants</option>
                  </select>
                </div>
              </div>

              {formTargetScope === 'selected' && (
                <div>
                  <div className="mb-1 text-xs font-medium text-slate-600">
                    Select merchants
                  </div>
                  <div className="grid max-h-48 gap-1 overflow-y-auto rounded-md border border-slate-200 p-2 sm:grid-cols-2">
                    {(data?.filters.merchants ?? []).map((merchant) => (
                      <label
                        key={merchant.id}
                        className="flex items-center gap-2 rounded px-1.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={selectedOrgIds.includes(merchant.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedOrgIds((prev) =>
                              checked
                                ? [...prev, merchant.id]
                                : prev.filter((id) => id !== merchant.id),
                            );
                          }}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        <span>{merchant.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  id="announcement-publish-now"
                  type="checkbox"
                  checked={formPublishNow}
                  onChange={(e) => setFormPublishNow(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Publish now (uncheck to save as a draft)
              </label>

              {formError && (
                <p className="text-xs text-red-600">{formError}</p>
              )}

              <div className="flex gap-2">
                <Button type="submit" disabled={creating}>
                  {creating
                    ? 'Saving...'
                    : formPublishNow
                      ? 'Create and publish'
                      : 'Save draft'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={creating}
                  onClick={() => {
                    resetForm();
                    setShowForm(false);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-5">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search title or body"
            className="w-full sm:w-72"
          />
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {(data?.filters.categories ?? []).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={selectClass}
            aria-label="Filter by announcement status"
          >
            <option value="">All statuses</option>
            {(data?.filters.statuses ?? ['published', 'draft']).map((value) => (
              <option key={value} value={value}>
                {prettyLabel(value)}
              </option>
            ))}
          </select>
          {(search || category || status) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setCategory('');
                setStatus('');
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
            <p className="text-sm text-slate-500">Loading announcements...</p>
          ) : !data || data.items.length === 0 ? (
            <p className="text-sm text-slate-500">
              No announcements match your filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Announcement</th>
                    <th className="py-2 pr-3 font-medium">Category</th>
                    <th className="py-2 pr-3 font-medium">Audience</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Author</th>
                    <th className="py-2 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((item) => {
                    const targetNames = item.targetOrganizations
                      .map((org) => org.name)
                      .join(', ');
                    return (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-3 pr-3">
                          <Link
                            href={`/admin/announcements/${item.id}`}
                            className="font-medium text-slate-900 underline-offset-2 hover:underline"
                          >
                            {item.title}
                          </Link>
                          <div
                            className="max-w-[340px] truncate text-xs text-slate-500"
                            title={item.body}
                          >
                            {item.body}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <Badge
                            variant={announcementCategoryVariant(item.category)}
                          >
                            {prettyLabel(item.category)}
                          </Badge>
                        </td>
                        <td className="py-3 pr-3">
                          {item.targetScope === 'all' ? (
                            'All merchants'
                          ) : (
                            <>
                              <div>
                                {item.targetOrganizations.length} merchant
                                {item.targetOrganizations.length === 1
                                  ? ''
                                  : 's'}
                              </div>
                              <div
                                className="max-w-[220px] truncate text-xs text-slate-500"
                                title={targetNames}
                              >
                                {targetNames || '—'}
                              </div>
                            </>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          {item.publishedAt ? (
                            <>
                              <Badge variant="success">published</Badge>
                              <div className="mt-0.5 text-xs text-slate-500">
                                {formatDate(item.publishedAt)}
                              </div>
                            </>
                          ) : (
                            <Badge variant="warning">draft</Badge>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="max-w-[190px] truncate">
                            {item.createdByEmail ? item.createdByName : '—'}
                          </div>
                          {item.createdByEmail && (
                            <div className="max-w-[190px] break-all text-xs text-slate-500">
                              {item.createdByEmail}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3 text-slate-500">
                          {formatDate(item.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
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
