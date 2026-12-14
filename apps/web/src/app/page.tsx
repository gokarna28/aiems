'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';
import { RevenueChart } from '@/components/revenue-chart';
import { apiFetch } from '@/lib/api-client';

interface StoreRow {
  id: string;
  name: string;
  platform: string;
  domain: string;
  status: string;
}

function OverviewContent({ orgId, orgName }: { orgId: string; orgName: string }) {
  const [stores, setStores] = useState<StoreRow[]>([]);

  useEffect(() => {
    apiFetch<StoreRow[]>('/api/v1/stores', { organizationId: orgId })
      .then(setStores)
      .catch(() => setStores([]));
  }, [orgId]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{orgName}</h1>
          <p className="text-sm text-slate-500">
            Operations overview (Phase 1 SaaS foundation)
          </p>
        </div>
        <Link href="/stores">
          <Button>Register store</Button>
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Connected stores</CardDescription>
            <CardTitle className="text-2xl">{stores.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>7-day revenue</CardDescription>
            <CardTitle className="text-2xl">$0.00</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Open alerts</CardDescription>
            <CardTitle className="text-2xl">0</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Pending approvals</CardDescription>
            <CardTitle className="text-2xl">0</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Revenue trend</CardTitle>
          <CardDescription>
            Populates once store ingestion is enabled in Phase 2/3
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RevenueChart />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Registered stores</CardTitle>
          <CardDescription>
            Stores scoped to {orgName}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {stores.length === 0 ? (
            <p className="text-sm text-slate-500">
              No stores registered yet. Head to Stores to generate your first store API key and webhook secret.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {stores.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-medium">{s.name}</div>
                    <div className="text-xs text-slate-500">
                      {s.platform} · {s.domain}
                    </div>
                  </div>
                  <Badge variant="outline">{s.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function HomePage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => (
        <OverviewContent orgId={activeOrg.id} orgName={activeOrg.name} />
      )}
    </DashboardShell>
  );
}
