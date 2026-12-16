'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
} from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { API_BASE_URL } from '@/lib/api-client';
import { prettyLabel, statusVariant } from '@/lib/admin-format';
import type { WorkspaceSummary } from '@/lib/workspace';

type PlatformKey = 'wordpress' | 'laravel' | 'shopify' | 'custom';

interface PlatformGuide {
  key: PlatformKey;
  label: string;
  storePlatform: string;
  recommended: string;
  summary: string;
  steps: string[];
  note?: string;
}

const GUIDES: PlatformGuide[] = [
  {
    key: 'wordpress',
    label: 'WordPress / WooCommerce',
    storePlatform: 'woocommerce',
    recommended: 'WP Webhooks plugin (free, WordPress.org)',
    summary:
      'Use WP Webhooks to call AIEM from your WooCommerce site. AIEM does not have its own WordPress plugin yet.',
    steps: [
      'Register your store on the Stores page. Pick WooCommerce as the platform. Copy the API key and webhook secret. They are shown only once.',
      'In WordPress, install WooCommerce and the WP Webhooks plugin.',
      'In WP Webhooks, add a webhook that sends a POST request to the AIEM ping endpoint below. Add the header Authorization: Bearer <apiKey>.',
      'Send this once. Your store changes to connected.',
      'Add webhooks for these events: order created, order updated, product updated, and stock changed. Point them to the AIEM webhook URL for your store.',
    ],
    note: 'Webhook requests must be signed with your webhook secret. If WP Webhooks cannot sign the request, use a small custom WordPress plugin that calls the AIEM API and signs the body.',
  },
  {
    key: 'laravel',
    label: 'Laravel',
    storePlatform: 'laravel',
    recommended: 'A small Laravel app or Artisan command that calls the AIEM API',
    summary:
      'AIEM does not have a Laravel package yet. Connect your Laravel store with a small app or scheduled command that uses your API key.',
    steps: [
      'Register your store on the Stores page. Pick Laravel as the platform. Copy the API key and webhook secret.',
      'In your Laravel app, create a command or job that sends a POST request to the AIEM ping endpoint below with the header Authorization: Bearer <apiKey>.',
      'Schedule the command to run on a timer (for example every 5 minutes) with the Laravel scheduler.',
      'When an order or product changes, send a webhook event to the AIEM webhook URL for your store. Sign the body with your webhook secret.',
    ],
    note: 'You can call the API from Laravel with the built-in HTTP client (Http::withToken($apiKey)->post(...)).',
  },
  {
    key: 'shopify',
    label: 'Shopify',
    storePlatform: 'shopify',
    recommended: 'A Shopify custom app with webhooks',
    summary:
      'Use a Shopify custom app to send order and product events to AIEM.',
    steps: [
      'Register your store on the Stores page. Pick Shopify as the platform. Copy the API key and webhook secret.',
      'In Shopify admin, create a custom app and give it read access to products and orders.',
      'Create webhooks for orders/create, orders/updated, and products/update. Set the URL to the AIEM webhook URL for your store.',
      'Send one ping request from the app to the AIEM ping endpoint with your API key to mark the store as connected.',
    ],
  },
  {
    key: 'custom',
    label: 'Next.js / Custom',
    storePlatform: 'custom',
    recommended: 'Direct API calls from your own server',
    summary:
      'Any website that can send HTTP requests can connect to AIEM.',
    steps: [
      'Register your store on the Stores page. Pick Custom Website or Next.js. Copy the API key and webhook secret.',
      'From your server, send a POST request to the AIEM ping endpoint with the header Authorization: Bearer <apiKey>.',
      'Send product, order, and stock events to the AIEM webhook URL for your store.',
      'Sign each webhook body with the webhook secret so AIEM can verify it.',
    ],
  },
];

function IntegrationContent({
  summary,
}: {
  summary: WorkspaceSummary | null;
}) {
  const [active, setActive] = useState<PlatformKey>('wordpress');
  const guide = GUIDES.find((g) => g.key === active) ?? GUIDES[0]!;
  const pingUrl = `${API_BASE_URL}/api/v1/ingest/ping`;
  const webhookUrl = `${API_BASE_URL}/api/v1/ingest/webhooks/{storeId}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Integration</h1>
        <p className="text-sm text-slate-500">
          Follow the steps for your store platform. Register the store on the{' '}
          <Link href="/stores" className="font-medium text-slate-900 underline">
            Stores
          </Link>{' '}
          page first, then connect it with your API key.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {GUIDES.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setActive(item.key)}
            className={cn(
              'rounded-md border px-3 py-1.5 text-sm font-medium transition-colors',
              active === item.key
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{guide.label}</CardTitle>
          <CardDescription>{guide.summary}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
            <div className="text-xs uppercase tracking-wide text-slate-500">
              Recommended
            </div>
            <div className="mt-1 font-medium">{guide.recommended}</div>
          </div>

          <ol className="space-y-2 text-sm text-slate-600">
            {guide.steps.map((step, index) => (
              <li key={index} className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-medium text-white">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          {guide.note && (
            <p className="text-xs text-slate-500">{guide.note}</p>
          )}

          <div className="space-y-2 rounded-md border border-slate-200 p-3 font-mono text-xs">
            <div>
              <div className="font-sans text-xs text-slate-500">Ping endpoint</div>
              POST {pingUrl}
            </div>
            <div>
              <div className="font-sans text-xs text-slate-500">Webhook URL</div>
              POST {webhookUrl}
            </div>
            <div>
              <div className="font-sans text-xs text-slate-500">Auth header</div>
              Authorization: Bearer &lt;apiKey&gt;
            </div>
          </div>

          <p className="text-xs text-slate-500">
            When you register a store, the platform field should be{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5">
              {guide.storePlatform}
            </code>
            . The store changes to connected after the first ping or valid
            webhook event.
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
