'use client';

import React from 'react';
import Link from 'next/link';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { API_BASE_URL } from '@/lib/api-client';
import { prettyLabel, statusVariant } from '@/lib/admin-format';
import type { WorkspaceSummary } from '@/lib/workspace';

const WOOCOMMERCE_STEPS = [
  'Open Stores and click Add store. Enter your store name and WooCommerce website URL.',
  'Open the store connection page and copy the pairing code before it expires.',
  'In WordPress, make sure WooCommerce is active. Install and activate the AIEMS WooCommerce plugin.',
  'Open AIEMS in the WordPress admin menu, paste the pairing code, and click Connect.',
  'Return to the store connection page and click Refresh status. The store changes to connected.',
];

function IntegrationContent({
  summary,
}: {
  summary: WorkspaceSummary | null;
}) {
  const pairingUrl = `${API_BASE_URL}/api/v1/pairing/complete`;
  const pingUrl = `${API_BASE_URL}/api/v1/ingest/ping`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Integration</h1>
        <p className="text-sm text-slate-500">
          Connect your WooCommerce store with a pairing code. WooCommerce is the
          first supported platform.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>WordPress / WooCommerce</CardTitle>
          <CardDescription>
            Use the AIEMS WooCommerce plugin. The plugin connects outbound to
            AIEM over HTTPS. You do not need to open inbound access to your
            WordPress site.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
            <div className="text-xs uppercase tracking-wide text-slate-500">
              Recommended
            </div>
            <div className="mt-1 font-medium">
              AIEMS WooCommerce plugin with a one-time pairing code
            </div>
          </div>

          <ol className="space-y-2 text-sm text-slate-600">
            {WOOCOMMERCE_STEPS.map((step, index) => (
              <li key={index} className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-medium text-white">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <div className="space-y-2 rounded-md border border-slate-200 p-3 font-mono text-xs">
            <div>
              <div className="font-sans text-xs text-slate-500">
                Pairing endpoint (called by the plugin)
              </div>
              POST {pairingUrl}
            </div>
            <div>
              <div className="font-sans text-xs text-slate-500">
                Connection ping endpoint
              </div>
              POST {pingUrl}
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Start from the{' '}
            <Link
              href="/stores/new"
              className="font-medium text-slate-900 underline"
            >
              Add store
            </Link>{' '}
            page. Pairing codes expire after 15 minutes and can be used only
            once.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your integration requests</CardTitle>
          <CardDescription>
            Requests you sent to the AIEM team.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!summary || summary.integrationRequests.length === 0 ? (
            <p className="text-sm text-slate-500">No integration requests yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.integrationRequests.map((request) => (
                <div
                  key={request.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <div>
                    <div className="font-medium">{request.title}</div>
                    <div className="text-xs text-slate-500">
                      {prettyLabel(request.platform)}
                    </div>
                  </div>
                  <Badge variant={statusVariant(request.status)}>
                    {prettyLabel(request.status)}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function IntegrationPage() {
  return (
    <DashboardShell>
      {({ summary }) => <IntegrationContent summary={summary} />}
    </DashboardShell>
  );
}
