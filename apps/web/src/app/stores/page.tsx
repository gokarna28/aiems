'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { apiFetch } from '@/lib/api-client';
import {
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface PairingSummary {
  status: string;
  expiresAt: string | null;
}

interface StoreRecord {
  id: string;
  name: string;
  platform: string;
  domain: string;
  currency: string;
  timezone: string;
  status: string;
  lastSyncedAt: string | null;
  lastErrorMessage: string | null;
  credentials: Array<{ keyPrefix: string; scopes: string[] }>;
  pairing: PairingSummary;
}

function pairingText(pairing: PairingSummary): string {
  if (pairing.status === 'active' && pairing.expiresAt) {
    return `Pairing code active until ${formatDateTime(pairing.expiresAt)}`;
  }
  if (pairing.status === 'expired') return 'Pairing code expired';
  if (pairing.status === 'used') return 'Pairing code used';
  if (pairing.status === 'invalidated') return 'Pairing code replaced';
  return 'No pairing code yet';
}

function StoresContent({
  orgId,
  onStoresChanged,
}: {
  orgId: string;
  onStoresChanged: () => void;
}) {
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadStores = useCallback(() => {
    return apiFetch<StoreRecord[]>('/api/v1/stores', { organizationId: orgId })
      .then((data) => {
        setStores(data);
        setError(null);
      })
      .catch((err: unknown) => {
        setStores([]);
        setError(err instanceof Error ? err.message : 'Failed to load stores');
      })
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => {
    void loadStores();
  }, [loadStores]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Stores</h1>
          <p className="text-sm text-slate-500">
            Add your WooCommerce store and connect it with a pairing code.
          </p>
        </div>
        <Link href="/stores/new">
          <Button>Add store</Button>
        </Link>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div>
            <CardTitle>Your stores</CardTitle>
            <CardDescription>
              WooCommerce is the first supported platform.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setLoading(true);
              void loadStores();
              onStoresChanged();
            }}
          >
            Refresh
          </Button>
        </CardHeader>
        <CardContent className="divide-y divide-slate-100">
          {loading && stores.length === 0 ? (
            <p className="text-sm text-slate-500">Loading stores...</p>
          ) : stores.length === 0 ? (
            <div className="space-y-3 py-2">
              <p className="text-sm text-slate-500">No stores yet.</p>
              <Link href="/stores/new">
                <Button variant="outline">Add your first store</Button>
              </Link>
            </div>
          ) : (
            stores.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{s.name}</span>
                    <Badge variant={statusVariant(s.status)}>
                      {prettyLabel(s.status)}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-500">
                    {prettyLabel(s.platform)} · {s.domain} · {s.currency}
                    {s.credentials[0]?.keyPrefix && (
                      <>
                        {' '}
                        · Key prefix:{' '}
                        <code>{s.credentials[0].keyPrefix}</code>
                      </>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    {s.status === 'pending'
                      ? pairingText(s.pairing)
                      : s.lastSyncedAt
                        ? `last sync ${formatDateTime(s.lastSyncedAt)}`
                        : 'never synced'}
                  </div>
                  {s.lastErrorMessage && (
                    <div className="mt-1 text-xs text-red-600">
                      {s.lastErrorMessage}
                    </div>
                  )}
                </div>
                <Link href={`/stores/${s.id}/connect`}>
                  <Button variant="outline" size="sm">
                    {s.status === 'pending' ? 'Connect store' : 'View connection'}
                  </Button>
                </Link>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function StoresPage() {
  return (
    <DashboardShell>
      {({ activeOrg, refreshSummary }) => (
        <StoresContent
          orgId={activeOrg.id}
          onStoresChanged={refreshSummary}
        />
      )}
    </DashboardShell>
  );
}
