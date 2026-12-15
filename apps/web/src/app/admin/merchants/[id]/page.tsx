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
  Input,
} from '@aiem/ui';
import { apiFetch } from '@/lib/api-client';
import { SubscriptionManager } from '@/components/admin/subscription-manager';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface MerchantDetail {
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
    rejectionReason: string | null;
    businessEmail: string | null;
    websiteUrl: string | null;
    country: string | null;
    adminNotes: string | null;
    reviewedByUserId: string | null;
    reviewedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  members: Array<{
    id: string;
    userId: string;
    name: string;
    email: string;
    role: string;
    createdAt: string;
  }>;
  stores: Array<{
    id: string;
    name: string;
    platform: string;
    domain: string;
    status: string;
    lastSyncedAt: string | null;
    lastErrorMessage: string | null;
    createdAt: string;
  }>;
  subscription: {
    id: string;
    planId: string;
    status: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string;
    plan: {
      code: string;
      name: string;
      monthlyPriceCents: number;
      limits: {
        maxStores: number;
        monthlyAiUnits: number;
        monthlyApiRequests: number;
        maxUsers: number;
        storageMb: number;
        features: string[];
      };
    };
  } | null;
  integrationRequests: Array<{
    id: string;
    platform: string;
    title: string;
    status: string;
    createdAt: string;
    updatedAt: string;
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

type ActionKey = 'approve' | 'reject' | 'suspend' | 'reactivate';

const ACTIONS: Array<{
  key: ActionKey;
  label: string;
  from: string[];
  needsReason: boolean;
  variant: 'default' | 'outline' | 'destructive';
}> = [
  { key: 'approve', label: 'Approve', from: ['pending', 'approved'], needsReason: false, variant: 'default' },
  { key: 'reject', label: 'Reject', from: ['pending', 'approved'], needsReason: true, variant: 'destructive' },
  { key: 'suspend', label: 'Suspend', from: ['active', 'approved'], needsReason: true, variant: 'destructive' },
  { key: 'reactivate', label: 'Reactivate', from: ['suspended'], needsReason: false, variant: 'default' },
];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

export default function AdminMerchantDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [detail, setDetail] = useState<MerchantDetail | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<ActionKey | null>(null);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<MerchantDetail>(
        `/api/v1/admin/merchants/${encodeURIComponent(id)}`,
      );
      setDetail(data);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load merchant');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<MerchantDetail>(
      `/api/v1/admin/merchants/${encodeURIComponent(id)}`,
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
          err instanceof Error ? err.message : 'Failed to load merchant',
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

  const canManage = permissions.includes('merchants:manage');
  const canManageSubscriptions = permissions.includes('subscriptions:manage');
  const org = detail?.organization;
  const availableActions = org
    ? ACTIONS.filter((action) => action.from.includes(org.registrationStatus))
    : [];

  const submitAction = async (action: ActionKey) => {
    const config = ACTIONS.find((item) => item.key === action);
    if (!config) return;
    if (config.needsReason && reason.trim().length === 0) {
      setActionError(`A reason is required to ${action} this merchant.`);
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const body: Record<string, string> = { action };
      if (reason.trim()) body.reason = reason.trim();
      if (notes.trim()) body.notes = notes.trim();
      await apiFetch(`/api/v1/admin/merchants/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setReason('');
      setNotes('');
      setPendingAction(null);
      setActionMessage(`Merchant status updated (${action}).`);
      await load();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500">Loading merchant...</p>;
  }

  if (loadError || !detail || !org) {
    return (
      <Card className="border-red-200 bg-red-50">
        <CardContent className="pt-5 text-sm text-red-700">
          {loadError ?? 'Merchant not found'}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/admin/merchants"
            className="text-xs text-slate-500 hover:text-slate-900"
          >
            ← All merchants
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
            {org.name}
            <Badge variant={statusVariant(org.registrationStatus)}>
              {prettyLabel(org.registrationStatus)}
            </Badge>
          </h1>
          <p className="text-sm text-slate-500">
            {org.slug ? `/${org.slug} · ` : ''}
            {org.id}
          </p>
        </div>

        {canManage && availableActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {availableActions.map((action) => (
              <Button
                key={action.key}
                variant={action.variant}
                size="sm"
                disabled={submitting}
                onClick={() => {
                  setPendingAction(pendingAction === action.key ? null : action.key);
                  setActionError(null);
                  setActionMessage(null);
                }}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
      </div>

      {actionMessage && (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardContent className="pt-5 text-sm text-emerald-800">
            {actionMessage}
          </CardContent>
        </Card>
      )}

      {pendingAction && canManage && (
        <Card>
          <CardHeader>
            <CardTitle className="capitalize">
              {pendingAction} merchant
            </CardTitle>
            <CardDescription>
              {ACTIONS.find((item) => item.key === pendingAction)?.needsReason
                ? 'A reason is required. It is stored in the audit log.'
                : 'This change is written to the audit log.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Reason{' '}
                {ACTIONS.find((item) => item.key === pendingAction)?.needsReason
                  ? '(required)'
                  : '(optional)'}
              </label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  pendingAction === 'reject'
                    ? 'Example: business details could not be verified'
                    : pendingAction === 'suspend'
                      ? 'Example: unpaid invoice'
                      : 'Optional note'
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Internal notes (optional, saved on the merchant)
              </label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Visible to platform admins only"
              />
            </div>
            {actionError && <p className="text-xs text-red-600">{actionError}</p>}
            <div className="flex gap-2">
              <Button
                variant={
                  ACTIONS.find((item) => item.key === pendingAction)?.variant ??
                  'default'
                }
                disabled={submitting}
                onClick={() => submitAction(pendingAction)}
              >
                {submitting ? 'Saving...' : `Confirm ${pendingAction}`}
              </Button>
              <Button
                variant="ghost"
                disabled={submitting}
                onClick={() => {
                  setPendingAction(null);
                  setActionError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {!canManage && availableActions.length > 0 && (
        <p className="text-xs text-slate-500">
          Your role can view this merchant but cannot change its status.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Business profile</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Row label="Business email">{org.businessEmail ?? '—'}</Row>
              <Row label="Website">
                {org.websiteUrl ? (
                  <a
                    href={org.websiteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {org.websiteUrl}
                  </a>
                ) : (
                  '—'
                )}
              </Row>
              <Row label="Country">{org.country ?? '—'}</Row>
              <Row label="Joined">{formatDateTime(org.createdAt)}</Row>
              <Row label="Last reviewed">{formatDateTime(org.reviewedAt)}</Row>
              <Row label="Rejection reason">
                {org.rejectionReason ?? '—'}
              </Row>
              <div className="sm:col-span-2">
                <Row label="Internal notes">{org.adminNotes ?? '—'}</Row>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Subscription</CardTitle>
          </CardHeader>
          <CardContent>
            {!detail.subscription ? (
              <p className="text-sm text-slate-500">No subscription assigned.</p>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    {detail.subscription.plan.name} ·{' '}
                    {formatMoney(detail.subscription.plan.monthlyPriceCents)}/month
                  </span>
                  <Badge variant={statusVariant(detail.subscription.status)}>
                    {prettyLabel(detail.subscription.status)}
                  </Badge>
                </div>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Row label="Renews / ends">
                    {formatDate(detail.subscription.currentPeriodEnd)}
                  </Row>
                  <Row label="Trial ends">
                    {formatDate(detail.subscription.trialEndsAt)}
                  </Row>
                  <Row label="Stores limit">
                    {detail.subscription.plan.limits.maxStores}
                  </Row>
                  <Row label="Team limit">
                    {detail.subscription.plan.limits.maxUsers}
                  </Row>
                  <Row label="AI units / month">
                    {detail.subscription.plan.limits.monthlyAiUnits.toLocaleString()}
                  </Row>
                  <Row label="API requests / month">
                    {detail.subscription.plan.limits.monthlyApiRequests.toLocaleString()}
                  </Row>
                </dl>
              </div>
            )}
            {canManageSubscriptions && (
              <SubscriptionManager
                organizationId={org.id}
                subscription={
                  detail.subscription
                    ? {
                        id: detail.subscription.id,
                        planId: detail.subscription.planId,
                        status: detail.subscription.status,
                      }
                    : null
                }
                onUpdated={load}
              />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Team members</CardTitle>
            <CardDescription>{detail.members.length} member(s)</CardDescription>
          </CardHeader>
          <CardContent>
            {detail.members.length === 0 ? (
              <p className="text-sm text-slate-500">No members.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.members.map((item) => (
                  <div key={item.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{item.name}</div>
                        <div className="truncate text-xs text-slate-500">
                          {item.email}
                        </div>
                      </div>
                      <Badge variant="outline">{item.role}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Stores</CardTitle>
            <CardDescription>{detail.stores.length} connected</CardDescription>
          </CardHeader>
          <CardContent>
            {detail.stores.length === 0 ? (
              <p className="text-sm text-slate-500">No stores registered.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.stores.map((item) => (
                  <div key={item.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{item.name}</div>
                        <div className="truncate text-xs text-slate-500">
                          {item.platform} · {item.domain}
                        </div>
                      </div>
                      <Badge variant={statusVariant(item.status)}>
                        {prettyLabel(item.status)}
                      </Badge>
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {item.lastSyncedAt
                        ? `last sync ${formatDateTime(item.lastSyncedAt)}`
                        : 'never synced'}
                    </div>
                    {item.lastErrorMessage && (
                      <div className="mt-1 text-xs text-red-600">
                        {item.lastErrorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Integration requests</CardTitle>
          </CardHeader>
          <CardContent>
            {detail.integrationRequests.length === 0 ? (
              <p className="text-sm text-slate-500">No integration requests.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.integrationRequests.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <Link
                        href={`/admin/integration-requests/${item.id}`}
                        className="block truncate font-medium underline-offset-2 hover:underline"
                      >
                        {item.title}
                      </Link>
                      <div className="text-xs text-slate-500">
                        {item.platform} · {formatDate(item.createdAt)}
                      </div>
                    </div>
                    <Badge variant={statusVariant(item.status)}>
                      {prettyLabel(item.status)}
                    </Badge>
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
