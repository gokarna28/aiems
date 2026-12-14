'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aiem/ui';
import { DashboardShell } from '@/components/dashboard-shell';

export default function ProductsPage() {
  return (
    <DashboardShell>
      {({ activeOrg }) => (
        <div className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">Products & Inventory</h1>
          <Card>
            <CardHeader>
              <CardTitle>Catalog sync foundation</CardTitle>
              <CardDescription>
                Normalized products, variants, and stock levels for {activeOrg.name} will appear here after Phase 2/3 ingestion.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-slate-500">
              No synced products yet.
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
