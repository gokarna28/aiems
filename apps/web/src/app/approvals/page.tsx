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

interface ApprovalRow {
  id: string;
  actionType: string;
  payloadJson: Record<string, unknown>;
  status: string;
  proposedByType: string;
  errorMessage: string | null;
  storeName: string;
  createdAt: string;
}

function ApprovalsContent({
  orgId,
  connected,
  summaryLoaded,
}: {
  orgId: string;
  connected: boolean;
  summaryLoaded: boolean;
}) {
  const [items, setItems] = useState<ApprovalRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    apiFetch<{ items: ApprovalRow[] }>('/api/v1/commerce/approvals', {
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
            err instanceof Error ? err.message : 'Failed to load approvals',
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
        <h1 className="text-2xl font-bold tracking-tight">Approvals</h1>
        <p className="text-sm text-slate-500">
          Actions proposed by AIEM for your connected stores.
        </p>
      </div>

      {!connected ? (
        <ConnectStoreGate pageName="approvals" />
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
                Loading approvals...
              </CardContent>
            </Card>
          ) : items.length === 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>No proposed actions</CardTitle>
                <CardDescription>
                  AIEM has no actions waiting for review in your connected
                  stores.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <Card key={item.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={statusVariant(item.status)}>
                        {prettyLabel(item.status)}
                      </Badge>
                      <Badge variant="outline">
                        proposed by {prettyLabel(item.proposedByType)}
                      </Badge>
                    </div>
                    <CardTitle className="mt-2 text-base">
                      {item.actionType.replace(/[._]/g, ' ')}
                    </CardTitle>
                    <CardDescription>
                      {item.storeName} · {formatDateTime(item.createdAt)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                      {JSON.stringify(item.payloadJson, null, 2)}
                    </pre>
                    {item.errorMessage && (
                      <p className="text-xs text-red-600">
                        {item.errorMessage}
                      </p>
                    )}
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

export default function ApprovalsPage() {
  return (
    <DashboardShell>
      {({ activeOrg, connected, summaryLoaded }) => (
        <ApprovalsContent
          orgId={activeOrg.id}
          connected={connected}
          summaryLoaded={summaryLoaded}
        />
      )}
    </DashboardShell>
  );
}
