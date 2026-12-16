'use client';

import React, { useCallback, useEffect, useState } from 'react';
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
import { DashboardShell } from '@/components/dashboard-shell';
import { apiFetch } from '@/lib/api-client';
import {
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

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
}

interface RegisterResponse {
  store: StoreRecord;
  credentialsOneTime: {
    apiKey: string;
    keyPrefix: string;
    webhookSecret: string;
    scopes: string[];
  };
}

function StoresContent({
  orgId,
  onStoresChanged,
}: {
  orgId: string;
  onStoresChanged: () => void;
}) {
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('woocommerce');
  const [domain, setDomain] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [oneTimeCreds, setOneTimeCreds] = useState<
    RegisterResponse['credentialsOneTime'] | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadStores = useCallback(() => {
    setLoading(true);
    apiFetch<StoreRecord[]>('/api/v1/stores', { organizationId: orgId })
      .then(setStores)
      .catch(() => setStores([]))
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<RegisterResponse>('/api/v1/stores', {
        method: 'POST',
        organizationId: orgId,
        body: JSON.stringify({
          name,
          platform,
          domain,
          currency,
          timezone: 'UTC',
        }),
      });
      setOneTimeCreds(res.credentialsOneTime);
      setName('');
      setDomain('');
      loadStores();
      onStoresChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register store');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Stores</h1>
        <p className="text-sm text-slate-500">
          Register stores, connect them with an API key, and check their
          status.
        </p>
      </div>

      {oneTimeCreds && (
        <Card className="border-amber-300 bg-amber-50">
          <CardHeader>
            <CardTitle className="text-amber-900">
              Save your one-time store credentials
            </CardTitle>
            <CardDescription className="text-amber-800">
              For security, the full API key and webhook secret are shown only
              once.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 font-mono text-xs">
            <div>
              <strong>API Key:</strong> {oneTimeCreds.apiKey}
            </div>
            <div>
              <strong>Webhook Secret:</strong> {oneTimeCreds.webhookSecret}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Register a new store</CardTitle>
          <CardDescription>
            The store starts as pending until it connects with its API key.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleRegister} className="grid gap-4 md:grid-cols-4">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Store name"
              required
            />
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"
            >
              <option value="woocommerce">WooCommerce</option>
              <option value="shopify">Shopify</option>
              <option value="laravel">Laravel</option>
              <option value="nextjs">Next.js</option>
              <option value="custom">Custom Website</option>
              <option value="sandbox">Sandbox</option>
            </select>
            <Input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="shop.example.com"
              required
            />
            <div className="flex gap-2">
              <Input
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
                className="w-20"
              />
              <Button type="submit" className="flex-1">
                Register
              </Button>
            </div>
          </form>
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How a store becomes connected</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-slate-600">
          <p>
            After you register, the store starts as{' '}
            <Badge variant="warning">pending</Badge>.
          </p>
          <p>
            From your store server, call{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
              POST /api/v1/ingest/ping
            </code>{' '}
            with the header{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
              Authorization: Bearer &lt;apiKey&gt;
            </code>
            . After the first call, the store becomes{' '}
            <Badge variant="success">connected</Badge>.
          </p>
          <p>
            Signed webhook events also mark the store as connected. Products,
            orders, and alerts then appear in the dashboard.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>Your stores</CardTitle>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadStores();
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
            <p className="text-sm text-slate-500">No stores yet.</p>
          ) : (
            stores.map((s) => (
              <div key={s.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{s.name}</div>
                    <div className="text-xs text-slate-500">
                      {prettyLabel(s.platform)} · {s.domain} · {s.currency} ·
                      Key prefix:{' '}
                      <code>{s.credentials[0]?.keyPrefix ?? 'none'}</code>
                    </div>
                  </div>
                  <Badge variant={statusVariant(s.status)}>
                    {prettyLabel(s.status)}
                  </Badge>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  {s.lastSyncedAt
                    ? `last sync ${formatDateTime(s.lastSyncedAt)}`
                    : 'never synced'}
                </div>
                {s.lastErrorMessage && (
                  <div className="mt-1 text-xs text-red-600">
                    {s.lastErrorMessage}
                  </div>
                )}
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
