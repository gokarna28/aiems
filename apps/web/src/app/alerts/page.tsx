'use client';

import React, { useEffect, useState } from 'react';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { ConnectStoreGate } from '@/components/connected-gate';
import { apiFetch } from '@/lib/api-client';
import {
  formatDateTime,
  prettyLabel,
  statusVariant,
} from '@/lib/admin-format';

interface AlertRow {
  id: string;
  type: string;
  severity: string;
  status: string;
  title: string;
  description: string;
  storeName: string;
  createdAt: string;
}

function severityVariant(severity: string) {
  if (severity === 'critical') return 'destructive' as const;
  if (severity === 'warning') return 'warning' as const;
  return 'secondary' as const;
}

function AlertsContent({
  orgId,
  connected,
  summaryLoaded,
}: {
  orgId: string;
  connected: boolean;
  summaryLoaded: boolean;
}) {
  const [items, setItems] = useState<AlertRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    apiFetch<{ items: AlertRow[] }>('/api/v1/commerce/alerts', {
      organizationId: orgId,
    })
      .then((res) => {
        if (!cancelled) {
          setItems(res.items);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load alerts',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, connected]);

  if (!summaryLoaded) {
    return <p className="text-sm text-slate-500">Loading...</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Alerts</h1>
        <p className="text-sm text-slate-500">
          Stock and order problems found in your connected stores.
        </p>
      </div>

      {!connected ? (
        <ConnectStoreGate pageName="alerts" />
      ) : (
        <>
          {error && (
            <Card className="border-red-200 bg-red-50">
              <CardContent className="pt-5 text-sm text-red-700">
                {error}
              </CardContent>
            </Card>
          )}

          {!items ? (
            <Card>
              <CardContent className="pt-5 text-sm text-slate-500">
                Loading alerts...
              </CardContent>
            </Card>
          ) : items.length === 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>No alerts</CardTitle>
                <CardDescription>
                  AIEM found no open problems in your connected stores.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <div className="space-y-3">
              {items.map((alert) => (
                <Card key={alert.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={severityVariant(alert.severity)}>
                        {alert.severity}
                      </Badge>
                      <Badge variant={statusVariant(alert.status)}>
                        {prettyLabel(alert.status)}
                      </Badge>
                      <Badge variant="outline">{prettyLabel(alert.type)}</Badge>
                    </div>
                    <CardTitle className="mt-2 text-base">
                      {alert.title}
                    </CardTitle>
                    <CardDescription>{alert.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs text-slate-500">
                    {alert.storeName} · {formatDateTime(alert.createdAt)}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function AlertsPage() {
  return (
    <DashboardShell>
      {({ activeOrg, connected, summaryLoaded }) => (
        <AlertsContent
          orgId={activeOrg.id}
          connected={connected}
          summaryLoaded={summaryLoaded}
        />
      )}
    </DashboardShell>
  );
}
