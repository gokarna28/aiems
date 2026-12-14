'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';

export default function OrdersPage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
          <Card>
            <CardHeader>
              <CardTitle>Order stream foundation</CardTitle>
              <CardDescription>
                Canonical orders and line items for {activeOrg.name} will stream here once store webhooks or sync runs are enabled.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-slate-500">
              No synced orders yet.
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
