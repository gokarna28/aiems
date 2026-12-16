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
  status: string;
  lastSyncedAt: string | null;
  integratedAt: string | null;
  lastErrorMessage: string | null;
  pairing: PairingSummary;
}

interface StoredPairing {
  code: string;
  expiresAt: string;
}

function readStoredPairing(storeId: string): StoredPairing | null {
  try {
    const raw = window.sessionStorage.getItem(`aiem_pairing_${storeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPairing>;
    if (typeof parsed.code === 'string' && typeof parsed.expiresAt === 'string') {
      return { code: parsed.code, expiresAt: parsed.expiresAt };
    }
    return null;
  } catch {
    return null;
  }
}

function remainingLabel(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function ConnectContent({
  orgId,
  storeId,
  onStoresChanged,
}: {
  orgId: string;
  storeId: string;
  onStoresChanged: () => void;
}) {
  const [store, setStore] = useState<StoreRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<StoredPairing | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadStore = useCallback(async () => {
    try {
      const data = await apiFetch<StoreRecord>(
        `/api/v1/stores/${storeId}`,
        { organizationId: orgId },
      );
      setStore(data);
      setPairing((prev) => prev ?? readStoredPairing(storeId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load store');
    } finally {
      setLoading(false);
    }
  }, [orgId, storeId]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<StoreRecord>(`/api/v1/stores/${storeId}`, {
      organizationId: orgId,
    })
      .then((data) => {
        if (cancelled) return;
        setStore(data);
        setPairing((prev) => prev ?? readStoredPairing(storeId));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load store');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, storeId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!pairing) return;
    if (Date.parse(pairing.expiresAt) <= now) {
      try {
        window.sessionStorage.removeItem(`aiem_pairing_${storeId}`);
      } catch {
        // Ignore storage errors in private browsing modes.
      }
    }
  }, [pairing, now, storeId]);

  const generateCode = async () => {
    setGenerating(true);
    setError(null);
    setCopied(false);
    try {
      const res = await apiFetch<{ code: string; expiresAt: string }>(
        `/api/v1/stores/${storeId}/pairing-code`,
        { method: 'POST', organizationId: orgId },
      );
      const next = { code: res.code, expiresAt: res.expiresAt };
      setPairing(next);
      setNow(Date.now());
      try {
        window.sessionStorage.setItem(
          `aiem_pairing_${storeId}`,
          JSON.stringify(next),
        );
      } catch {
        // The code stays visible on this screen even if storage is blocked.
      }
      await loadStore();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to generate pairing code',
      );
    } finally {
      setGenerating(false);
    }
  };

  const copyCode = async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-slate-500">Loading store...</p>;
  }

  if (!store) {
    return (
      <div className="space-y-4">
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">
            {error ?? 'Store not found.'}
          </CardContent>
        </Card>
        <Link href="/stores">
          <Button variant="outline">Back to stores</Button>
        </Link>
      </div>
    );
  }

  const isConnected = store.status === 'connected';
  const expiresAtMs = pairing ? Date.parse(pairing.expiresAt) : 0;
  const pairingActive = Boolean(pairing && expiresAtMs > now);
  const pairingExpired = Boolean(pairing && expiresAtMs <= now);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/stores"
          className="text-xs font-medium text-slate-500 hover:text-slate-900"
        >
          ← Back to stores
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">{store.name}</h1>
          <Badge variant={statusVariant(store.status)}>
            {prettyLabel(store.status)}
          </Badge>
        </div>
        <p className="text-sm text-slate-500">
          {prettyLabel(store.platform)} · {store.domain} · {store.currency}
        </p>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-5 text-sm text-red-700">{error}</CardContent>
        </Card>
      )}

      {isConnected ? (
        <Card className="border-emerald-200 bg-emerald-50">
          <CardHeader>
            <div className="flex items-center gap-2">
              <CardTitle>Store connected</CardTitle>
              <Badge variant="success">Connected</Badge>
            </div>
            <CardDescription>
              {store.integratedAt
                ? `Connected on ${formatDateTime(store.integratedAt)}.`
                : 'The WooCommerce plugin is connected to this store.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/dashboard">
              <Button>Go to dashboard</Button>
            </Link>
            <Button
              variant="outline"
              onClick={() => {
                loadStore();
                onStoresChanged();
              }}
            >
              Refresh status
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Connection pending</CardTitle>
                <CardDescription>
                  The store stays pending until the WooCommerce plugin pairs with
                  this code.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  loadStore();
                  onStoresChanged();
                }}
              >
                Refresh status
              </Button>
            </CardHeader>
            <CardContent className="text-sm text-slate-600">
              {store.pairing.status === 'active' && store.pairing.expiresAt ? (
                <p>
                  Current pairing code status: active until{' '}
                  {formatDateTime(store.pairing.expiresAt)}.
                </p>
              ) : store.pairing.status === 'expired' ? (
                <p>Your last pairing code expired. Generate a new code.</p>
              ) : store.pairing.status === 'invalidated' ? (
                <p>
                  Your last pairing code was replaced. Use the newest code.
                </p>
              ) : (
                <p>No active pairing code.</p>
              )}
            </CardContent>
          </Card>

          <Card className={pairingActive ? 'border-slate-900' : undefined}>
            <CardHeader>
              <CardTitle>Pairing code</CardTitle>
              <CardDescription>
                Enter this code in the AIEMS WooCommerce plugin. It works once
                and expires after 15 minutes.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {pairingActive && pairing ? (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-5 py-3 font-mono text-2xl font-bold tracking-widest text-slate-900">
                      {pairing.code}
                    </div>
                    <Button variant="outline" onClick={copyCode}>
                      {copied ? 'Copied' : 'Copy code'}
                    </Button>
                  </div>
                  <p className="text-sm text-slate-600">
                    Expires in{' '}
                    <span className="font-semibold text-slate-900">
                      {remainingLabel(expiresAtMs - now)}
                    </span>{' '}
                    ({formatDateTime(pairing.expiresAt)}).
                  </p>
                </>
              ) : pairingExpired ? (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  This pairing code has expired. Generate a new code and try
                  again.
                </div>
              ) : (
                <p className="text-sm text-slate-600">
                  For security, pairing codes are shown only once. Generate a new
                  code to connect this store.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={pairingActive ? 'outline' : 'default'}
                  onClick={generateCode}
                  disabled={generating}
                >
                  {generating
                    ? 'Generating...'
                    : pairingActive
                      ? 'Generate new code'
                      : 'Generate pairing code'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    loadStore();
                    onStoresChanged();
                  }}
                >
                  Retry connection check
                </Button>
              </div>
              {pairingActive && (
                <p className="text-xs text-slate-500">
                  Generating a new code cancels the current code.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Plugin installation instructions</CardTitle>
              <CardDescription>
                Follow these steps on your WordPress site.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600">
                <li>Make sure WooCommerce is installed and active in WordPress.</li>
                <li>Install the AIEMS WooCommerce plugin and activate it.</li>
                <li>
                  Open <span className="font-medium text-slate-900">AIEMS</span>{' '}
                  in the WordPress admin menu.
                </li>
                <li>Paste the pairing code above and click Connect.</li>
                <li>
                  Return to this page. Click Refresh status. The store changes
                  to Connected.
                </li>
              </ol>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export default function StoreConnectPage() {
  const params = useParams<{ storeId: string }>();
  const storeId = Array.isArray(params.storeId)
    ? params.storeId[0] ?? ''
    : params.storeId ?? '';
  return (
    <DashboardShell>
      {({ activeOrg, refreshSummary }) => (
        <ConnectContent
          orgId={activeOrg.id}
          storeId={storeId}
          onStoresChanged={refreshSummary}
        />
      )}
    </DashboardShell>
  );
}
