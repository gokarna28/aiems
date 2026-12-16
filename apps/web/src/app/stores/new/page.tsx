'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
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

interface RegisterResponse {
  store: { id: string; name: string; domain: string; status: string };
  pairing: { code: string; expiresAt: string };
}

function AddStoreForm({
  orgId,
  onStoreAdded,
}: {
  orgId: string;
  onStoreAdded: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<RegisterResponse>('/api/v1/stores', {
        method: 'POST',
        organizationId: orgId,
        body: JSON.stringify({
          name,
          platform: 'woocommerce',
          websiteUrl,
          currency,
          timezone: 'UTC',
        }),
      });
      try {
        window.sessionStorage.setItem(
          `aiem_pairing_${res.store.id}`,
          JSON.stringify(res.pairing),
        );
      } catch {
        // The pairing code can be regenerated on the connection page.
      }
      onStoreAdded();
      router.push(`/stores/${res.store.id}/connect`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add store');
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/stores"
          className="text-xs font-medium text-slate-500 hover:text-slate-900"
        >
          ← Back to stores
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Add store</h1>
        <p className="text-sm text-slate-500">
          Register your WooCommerce store. You will get a pairing code for the
          plugin in the next step.
        </p>
      </div>

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Store details</CardTitle>
          <CardDescription>
            Enter the store name and the full WooCommerce website URL.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Store name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My WooCommerce store"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                WooCommerce website URL
              </label>
              <Input
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://shop.example.com"
                required
              />
              <p className="mt-1 text-xs text-slate-500">
                Use the site address where WooCommerce is installed.
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Platform
              </label>
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                WooCommerce
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Store currency
              </label>
              <Input
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
                className="w-24"
              />
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Adding store...' : 'Add store'}
              </Button>
              <Link href="/stores">
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AddStorePage() {
  return (
    <DashboardShell>
      {({ activeOrg, refreshSummary }) => (
        <AddStoreForm orgId={activeOrg.id} onStoreAdded={refreshSummary} />
      )}
    </DashboardShell>
  );
}
