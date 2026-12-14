'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';

export default function AlertsPage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">Alerts</h1>
          <Card>
            <CardHeader>
              <CardTitle>Operational alerts</CardTitle>
              <CardDescription>
                Low-stock, anomaly, and fulfillment alerts for {activeOrg.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-slate-500">
              No open alerts.
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
