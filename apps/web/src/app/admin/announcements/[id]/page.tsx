'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import {
  announcementCategoryVariant,
  formatDateTime,
  prettyLabel,
} from '@/lib/admin-format';

interface AnnouncementDetail {
  announcement: {
    id: string;
    title: string;
    body: string;
    category: string;
    targetScope: string;
    targetOrganizationIds: string[];
    publishedAt: string | null;
    createdByUserId: string | null;
    createdAt: string;
  };
  createdBy: {
    id: string;
    name: string;
    email: string;
  } | null;
  targetOrganizations: Array<{
    id: string;
    name: string;
    slug: string | null;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    actorEmail: string | null;
    ipAddress: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

interface AdminMe {
  permissions: string[];
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

export default function AdminAnnouncementDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [detail, setDetail] = useState<AnnouncementDetail | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [changing, setChanging] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<AnnouncementDetail>(
        `/api/v1/admin/announcements/${encodeURIComponent(id)}`,
      );
      setDetail(data);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load announcement',
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<AnnouncementDetail>(
      `/api/v1/admin/announcements/${encodeURIComponent(id)}`,
    )
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load announcement',
        );
        setLoading(false);
      });
    apiFetch<AdminMe>('/api/v1/admin/me')
      .then((me) => {
        if (!cancelled) setPermissions(me.permissions);
      })
      .catch(() => {
        // Permissions are optional for viewing; actions stay hidden on failure.
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const canManage = permissions.includes('announcements:manage');

  const setPublished = async (published: boolean) => {
    setChanging(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await apiFetch(
        `/api/v1/admin/announcements/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ published }),
        },
      );
      setActionMessage(
        published ? 'Announcement published.' : 'Announcement moved to draft.',
      );
      await load();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to update announcement',
      );
    } finally {
      setChanging(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500">Loading announcement...</p>;
  }

  if (loadError || !detail) {
    return (
      <Card className="border-red-200 bg-red-50">
        <CardContent className="pt-5 text-sm text-red-700">
          {loadError ?? 'Announcement not found'}
        </CardContent>
      </Card>
    );
  }

  const { announcement, createdBy } = detail;
  const published = Boolean(announcement.publishedAt);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/admin/announcements"
            className="text-xs text-slate-500 hover:text-slate-900"
          >
            ← All announcements
          </Link>
          <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
            {announcement.title}
            <Badge variant={announcementCategoryVariant(announcement.category)}>
              {prettyLabel(announcement.category)}
            </Badge>
            <Badge variant={published ? 'success' : 'warning'}>
              {published ? 'published' : 'draft'}
            </Badge>
          </h1>
          <p className="text-sm text-slate-500">
            {announcement.targetScope === 'all'
              ? 'All merchants'
              : `${detail.targetOrganizations.length} selected merchant${
                  detail.targetOrganizations.length === 1 ? '' : 's'
                }`}
          </p>
        </div>

        {canManage && (
          <Button
            size="sm"
            variant={published ? 'outline' : 'default'}
            disabled={changing}
            onClick={() => setPublished(!published)}
          >
            {changing
              ? 'Saving...'
              : published
                ? 'Move to draft'
                : 'Publish announcement'}
          </Button>
        )}
      </div>

      {actionMessage && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="pt-5 text-sm text-emerald-800">
            {actionMessage}
          </CardContent>
        </Card>
      )}
      {actionError && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">
            {actionError}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Announcement content</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="whitespace-pre-wrap text-sm text-slate-700">
            {announcement.body}
          </p>
          <dl className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <Row label="Category">
              <Badge variant={announcementCategoryVariant(announcement.category)}>
                {prettyLabel(announcement.category)}
              </Badge>
            </Row>
            <Row label="Author">
              {createdBy ? `${createdBy.name} (${createdBy.email})` : '—'}
            </Row>
            <Row label="Created">
              {formatDateTime(announcement.createdAt)}
            </Row>
            <Row label="Published">
              {formatDateTime(announcement.publishedAt)}
            </Row>
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Audience</CardTitle>
            <CardDescription>
              {announcement.targetScope === 'all'
                ? 'Visible to all merchants.'
                : 'Visible only to the selected merchants.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {announcement.targetScope === 'all' ? (
              <p className="text-sm text-slate-600">All merchants.</p>
            ) : detail.targetOrganizations.length === 0 ? (
              <p className="text-sm text-slate-500">No merchants selected.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.targetOrganizations.map((org) => (
                  <div
                    key={org.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <Link
                      href={`/admin/merchants/${org.id}`}
                      className="font-medium text-slate-900 underline-offset-2 hover:underline"
                    >
                      {org.name}
                    </Link>
                    <span className="text-xs text-slate-500">
                      {org.slug ?? org.id}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Audit history</CardTitle>
            <CardDescription>Newest 20 entries</CardDescription>
          </CardHeader>
          <CardContent>
            {detail.auditLogs.length === 0 ? (
              <p className="text-sm text-slate-500">No audit entries yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.auditLogs.map((entry) => (
                  <div key={entry.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <code className="truncate text-xs text-slate-700">
                        {entry.action}
                      </code>
                      <span className="shrink-0 text-xs text-slate-400">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {entry.actorEmail ?? 'system'}
                      {entry.actorRole ? ` · ${entry.actorRole}` : ''}
                      {entry.ipAddress ? ` · ${entry.ipAddress}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
