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
import {
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface StoreDetail {
  store: {
    id: string;
    name: string;
    platform: string;
    domain: string;
    currency: string;
    timezone: string;
    status: string;
    capabilities: Record<string, boolean> | null;
    lastSyncedAt: string | null;
    integratedAt: string | null;
    lastErrorMessage: string | null;
    createdAt: string;
    updatedAt: string;
  };
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
    businessEmail: string | null;
  };
  credentials: Array<{
    id: string;
    keyPrefix: string;
    scopes: string[];
    lastUsedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
  }>;
  syncRuns: Array<{
    id: string;
    syncType: string;
    status: string;
    itemsProcessed: number;
    errorMessage: string | null;
    startedAt: string;
    completedAt: string | null;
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

interface OneTimeSecrets {
  apiKey: string;
  keyPrefix: string;
  webhookSecret: string;
  scopes: string[];
}

const STORE_STATUSES = [
  'pending',
  'connected',
  'syncing',
  'error',
  'disconnected',
];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-800">{children}</dd>
    </div>
  );
}

export default function AdminStoreDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [detail, setDetail] = useState<StoreDetail | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusInput, setStatusInput] = useState('pending');
  const [errorMessageInput, setErrorMessageInput] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  const [rotating, setRotating] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [secrets, setSecrets] = useState<OneTimeSecrets | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<StoreDetail>(
        `/api/v1/admin/stores/${encodeURIComponent(id)}`,
      );
      setDetail(data);
      setStatusInput(data.store.status);
      setErrorMessageInput(data.store.lastErrorMessage ?? '');
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load store');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<StoreDetail>(`/api/v1/admin/stores/${encodeURIComponent(id)}`)
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        setStatusInput(data.store.status);
        setErrorMessageInput(data.store.lastErrorMessage ?? '');
        setLoadError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load store');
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

  const canManage = permissions.includes('stores:manage');

  const saveStatus = async () => {
    setSavingStatus(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await apiFetch(`/api/v1/admin/stores/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: statusInput,
          lastErrorMessage:
            statusInput === 'error' && errorMessageInput.trim()
              ? errorMessageInput.trim()
              : undefined,
        }),
      });
      setActionMessage('Store status updated.');
      await load();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setSavingStatus(false);
    }
  };

  const rotateCredentials = async () => {
    setRotating(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const result = await apiFetch<{
        credentialsOneTime: OneTimeSecrets;
      }>(`/api/v1/admin/stores/${encodeURIComponent(id)}/credentials/rotate`, {
        method: 'POST',
      });
      setSecrets(result.credentialsOneTime);
      setActionMessage(
        'Credentials rotated. Old credentials are revoked. Copy the new secrets now: they are shown only once.',
      );
      await load();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setRotating(false);
    }
  };

  const revokeCredentials = async () => {
    setRevoking(true);
    setActionError(null);
    setActionMessage(null);
    try {
      await apiFetch(
        `/api/v1/admin/stores/${encodeURIComponent(id)}/credentials/revoke`,
        { method: 'POST' },
      );
      setConfirmRevoke(false);
      setActionMessage('Active credentials revoked.');
      await load();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setRevoking(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500">Loading store...</p>;
  }

  if (loadError || !detail) {
    return (
      <Card className="border-red-200 bg-red-50">
        <CardContent className="pt-5 text-sm text-red-700">
          {loadError ?? 'Store not found'}
        </CardContent>
      </Card>
    );
  }

  const { store, organization } = detail;
  const activeCredentials = detail.credentials.filter((cred) => !cred.revokedAt);

  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/admin/stores"
          className="text-xs text-slate-500 hover:text-slate-900"
        >
          ← All stores
        </Link>
        <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
          {store.name}
          <Badge variant={statusVariant(store.status)}>
            {prettyLabel(store.status)}
          </Badge>
        </h1>
        <p className="text-sm text-slate-500">
          {prettyLabel(store.platform)} · {store.domain}
        </p>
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

      {secrets && (
        <Card className="border-amber-200 bg-amber-50">
          <CardHeader>
            <CardTitle className="text-base">New credentials (one-time view)</CardTitle>
            <CardDescription>
              These secrets are not stored in plain text. Copy them now.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div>
              <div className="text-xs font-medium text-slate-600">API key</div>
              <code className="mt-1 block break-all rounded bg-white p-2 text-xs">
                {secrets.apiKey}
              </code>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600">
                Webhook secret
              </div>
              <code className="mt-1 block break-all rounded bg-white p-2 text-xs">
                {secrets.webhookSecret}
              </code>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Store profile</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Row label="Merchant">
                <Link
                  href={`/admin/merchants/${organization.id}`}
                  className="underline underline-offset-2"
                >
                  {organization.name}
                </Link>
              </Row>
              <Row label="Merchant status">
                <Badge variant={statusVariant(organization.registrationStatus)}>
                  {prettyLabel(organization.registrationStatus)}
                </Badge>
              </Row>
              <Row label="Platform">{prettyLabel(store.platform)}</Row>
              <Row label="Domain">{store.domain}</Row>
              <Row label="Currency">{store.currency}</Row>
              <Row label="Timezone">{store.timezone}</Row>
              <Row label="Created">{formatDateTime(store.createdAt)}</Row>
              <Row label="Integrated">{formatDateTime(store.integratedAt)}</Row>
              <Row label="Last sync">{formatDateTime(store.lastSyncedAt)}</Row>
              <Row label="Updated">{formatDateTime(store.updatedAt)}</Row>
              <div className="sm:col-span-2">
                <Row label="Last error">
                  {store.lastErrorMessage ?? '—'}
                </Row>
              </div>
            </dl>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Store status</CardTitle>
              <CardDescription>
                Change the store status. The change is written to the audit log.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {canManage ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      Status
                    </label>
                    <select
                      value={statusInput}
                      onChange={(e) => setStatusInput(e.target.value)}
                      className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                      aria-label="Store status"
                    >
                      {STORE_STATUSES.map((value) => (
                        <option key={value} value={value}>
                          {prettyLabel(value)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {statusInput === 'error' && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Error message (optional)
                      </label>
                      <Input
                        value={errorMessageInput}
                        onChange={(e) => setErrorMessageInput(e.target.value)}
                        placeholder="Example: SSL upstream timed out"
                      />
                    </div>
                  )}
                  <Button
                    size="sm"
                    disabled={savingStatus || statusInput === store.status}
                    onClick={saveStatus}
                  >
                    {savingStatus ? 'Saving...' : 'Save status'}
                  </Button>
                </>
              ) : (
                <p className="text-xs text-slate-500">
                  Your role can view this store but cannot change its status or
                  credentials.
                </p>
              )}
            </CardContent>
          </Card>

          {canManage && (
            <Card>
              <CardHeader>
                <CardTitle>Credentials</CardTitle>
                <CardDescription>
                  Rotate to issue a new key and webhook secret. Revoke to block
                  all active keys.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={rotating || revoking}
                    onClick={rotateCredentials}
                  >
                    {rotating ? 'Rotating...' : 'Rotate credentials'}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={
                      rotating || revoking || activeCredentials.length === 0
                    }
                    onClick={() => {
                      setConfirmRevoke(true);
                      setActionError(null);
                      setActionMessage(null);
                    }}
                  >
                    Revoke active credentials
                  </Button>
                </div>
                {confirmRevoke && (
                  <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                    <p>
                      This blocks {activeCredentials.length} active credential
                      key(s) for this store. This action cannot be undone.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={revoking}
                        onClick={revokeCredentials}
                      >
                        {revoking ? 'Revoking...' : 'Confirm revoke'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={revoking}
                        onClick={() => setConfirmRevoke(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Credentials history</CardTitle>
          <CardDescription>
            {activeCredentials.length} active, {detail.credentials.length} total
          </CardDescription>
        </CardHeader>
        <CardContent>
          {detail.credentials.length === 0 ? (
            <p className="text-sm text-slate-500">No credentials found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3 font-medium">Key prefix</th>
                    <th className="py-2 pr-3 font-medium">Scopes</th>
                    <th className="py-2 pr-3 font-medium">Created</th>
                    <th className="py-2 pr-3 font-medium">Last used</th>
                    <th className="py-2 font-medium">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.credentials.map((cred) => (
                    <tr key={cred.id}>
                      <td className="py-2.5 pr-3">
                        <code className="text-xs">{cred.keyPrefix}…</code>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500">
                        {cred.scopes.join(', ')}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500">
                        {formatDateTime(cred.createdAt)}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500">
                        {formatDateTime(cred.lastUsedAt)}
                      </td>
                      <td className="py-2.5">
                        {cred.revokedAt ? (
                          <Badge variant="destructive">
                            revoked {formatDateTime(cred.revokedAt)}
                          </Badge>
                        ) : (
                          <Badge variant="success">active</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Sync runs</CardTitle>
            <CardDescription>
              Newest {detail.syncRuns.length} run(s)
            </CardDescription>
          </CardHeader>
          <CardContent>
            {detail.syncRuns.length === 0 ? (
              <p className="text-sm text-slate-500">No sync runs yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {detail.syncRuns.map((run) => (
                  <div key={run.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{run.syncType}</span>
                      <Badge variant={statusVariant(run.status)}>
                        {prettyLabel(run.status)}
                      </Badge>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {run.itemsProcessed} item(s) · started{' '}
                      {formatDateTime(run.startedAt)}
                      {run.completedAt
                        ? ` · ended ${formatDateTime(run.completedAt)}`
                        : ''}
                    </div>
                    {run.errorMessage && (
                      <div className="mt-1 text-xs text-red-600">
                        {run.errorMessage}
                      </div>
                    )}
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
